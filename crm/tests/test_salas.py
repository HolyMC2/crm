"""Salas on a site: rooms on records, membership plus record read, messages, mentions, archive.

The record is Frappe's own Note: a private note is readable by its owner only, a public one by
every desk user, and only its owner may change it. So the same three people show each rule:
Ana owns the notes, Beto and Carla are coworkers, and only Ana and the owner role may change a
note.

Salas rules without a bench: settings parsing, who a record names, previews, mentions.
"""

import json
from unittest import TestCase
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from crm.api import salas as api
from crm.salas import access, jobs, messages, rooms, rules, settings

ANA = "salas-ana@example.invalid"

BETO = "salas-beto@example.invalid"

CARLA = "salas-carla@example.invalid"

DUENO = "salas-dueno@example.invalid"

BOT = "salas-bot@example.invalid"

# the owner who also buys and hires: reads suppliers and workers
COMPRAS = "salas-compras@example.invalid"

ASSISTANT = {"user": BOT, "name": "Asistente"}


def card_handler(message, card, action, user, value=None):
	"""A stand-in app's card handler (`salas_card_handlers`): answers with what was tapped."""
	return {"answer": f"{action}:{value or ''}", "actions": []}


def note_boss(doc):
	"""A stand-in app's people source (`salas_member_sources`): Carla is every note's boss."""
	return [CARLA]


def note_preset(doctype):
	"""A stand-in app's preset (`salas_type_presets`): a field Note lacks is dropped."""
	return {
		"members": ["owner", "_jefe", "_assign", "nope"],
		"closed_field": "notify_on_login",
		"closed_values": ["1"],
	}


HANDED = []


def outside_sender(message, members, customer, user):
	"""A stand-in app that reaches people outside (`salas_outside_send`): it logs what it was handed and
	writes each person's delivery row the way a real one does."""
	from crm.salas import outside

	HANDED.append((message.name, [(m.name, m.reviewed) for m in members], customer, user))
	for member in members:
		outside.record(
			message.name, member.channel, "In review" if member.reviewed else "Waiting", member=member.name
		)


def outside_party(kind, label, phone=None, email=None, **extra):
	"""A supplier with a contact, an outside contact, or a worker without an account."""
	if kind == "Employee":
		doc = frappe.get_doc(
			{
				"doctype": "Employee",
				"first_name": label,
				"gender": "Male",
				"date_of_birth": "1990-01-01",
				"date_of_joining": "2020-01-01",
				"company": frappe.defaults.get_global_default("company")
				or frappe.get_all("Company", pluck="name", limit=1)[0],
				"status": "Active",
				"cell_number": phone,
				**extra,
			}
		)
		doc.insert(ignore_permissions=True)
		return doc.name
	party = None
	if kind == "Supplier":
		supplier = frappe.get_doc({"doctype": "Supplier", "supplier_name": label})
		supplier.flags.ignore_mandatory = True
		supplier.insert(ignore_permissions=True)
		party = supplier.name
	contact = frappe.get_doc(
		{
			"doctype": "Contact",
			"first_name": label if kind != "Supplier" else f"Ventas {label}",
			"phone_nos": [{"phone": phone, "is_primary_mobile_no": 1}] if phone else [],
			"email_ids": [{"email_id": email, "is_primary": 1}] if email else [],
			"links": [{"link_doctype": "Supplier", "link_name": party}] if party else extra.get("links", []),
		}
	)
	contact.insert(ignore_permissions=True)
	return party or contact.name


def ensure_user(email, roles=("Sales User",)):
	if not frappe.db.exists("User", email):
		frappe.get_doc(
			{
				"doctype": "User",
				"email": email,
				"first_name": email.split("@")[0].split("-")[1].capitalize(),
				"send_welcome_email": 0,
				"user_type": "System User",
				"roles": [{"role": role} for role in roles],
			}
		).insert(ignore_permissions=True)
	return email


def configure(enabled=1, members="owner\n_assign", closed_field="notify_on_login", closed_values="1", days=7):
	doc = frappe.get_single("Salas Settings")
	doc.enabled = enabled
	doc.archive_after_days = days
	doc.show_text_in_notifications = 0
	doc.set("record_types", [])
	doc.append(
		"record_types",
		{
			"record_doctype": "Note",
			"member_fields": members,
			"closed_field": closed_field,
			"closed_values": closed_values,
		},
	)
	doc.save(ignore_permissions=True)
	settings.clear_cache()


def note(owner, public=0, title="Pantalla iPhone 13"):
	"""A note `owner` wrote; «public» is the owner role's field (permlevel 1), set after."""
	frappe.set_user(owner)
	doc = frappe.get_doc({"doctype": "Note", "title": title, "content": "x"})
	doc.insert()
	frappe.set_user("Administrator")
	frappe.db.set_value("Note", doc.name, "public", 1 if public else 0)
	doc.reload()
	return doc


class TestSalas(IntegrationTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		for user in (ANA, BETO, CARLA):
			ensure_user(user)
		ensure_user(DUENO, roles=("System Manager", "Sales User"))

	def setUp(self):
		frappe.set_user("Administrator")
		configure()

	def tearDown(self):
		frappe.set_user("Administrator")
		settings.clear_cache()

	def as_user(self, user):
		frappe.set_user(user)
		self.addCleanup(frappe.set_user, "Administrator")

	# ── settings ──────────────────────────────────────────────────────────────

	def test_rooms_are_off_until_the_owner_turns_them_on(self):
		configure(enabled=0)
		doc = note(ANA, public=1)
		self.as_user(ANA)
		with self.assertRaises(frappe.PermissionError):
			api.open_for_record("Note", doc.name)
		self.assertEqual(api.status()["enabled"], False)
		self.assertEqual(rooms.for_record("Note", doc.name)["enabled"], False)

	def test_only_the_owner_changes_settings(self):
		self.as_user(BETO)
		with self.assertRaises(frappe.PermissionError):
			api.save_settings(json.dumps({"enabled": 0}))
		with self.assertRaises(frappe.PermissionError):
			api.settings_page()
		frappe.set_user(DUENO)
		page = api.save_settings(json.dumps({"archive_after_days": 3, "show_text": 1}))
		self.assertEqual(page["archive_after_days"], 3)
		self.assertTrue(page["show_text"])
		self.assertTrue(settings.get()["show_text"])

	def test_settings_refuse_a_field_that_names_nobody(self):
		doc = frappe.get_single("Salas Settings")
		doc.record_types[0].member_fields = "title"
		with self.assertRaises(frappe.ValidationError):
			doc.save(ignore_permissions=True)
		doc.reload()
		doc.append("record_types", {"record_doctype": "Salas Settings"})
		with self.assertRaises(frappe.ValidationError):
			doc.save(ignore_permissions=True)

	def test_adding_a_record_type_suggests_from_metadata(self):
		frappe.set_user(DUENO)
		page = settings.add_type("Event")
		event = next(row for row in page["types"] if row["doctype"] == "Event")
		self.assertIn("_assign", event["members"])
		self.assertIn("owner", {o["fieldname"] for o in event["member_options"]})
		# the same type again is a no-op
		again = settings.add_type("Event")
		self.assertEqual(sum(1 for row in again["types"] if row["doctype"] == "Event"), 1)
		settings.remove_type("Event")
		self.assertNotIn("Event", settings.get()["types"])

	def test_business_settings_rows_change_rooms(self):
		from crm import business_settings

		frappe.set_user(DUENO)
		business_settings.set_switch("crm.salas", 0)
		self.assertFalse(settings.enabled())
		business_settings.set_switch("crm.salas", 1)
		self.assertTrue(settings.enabled())
		row = next(r for r in business_settings.curated() if r["key"] == "crm.salas.registros")
		self.assertIn("Note", row["value"])
		business_settings.set_choice("crm.salas.registros", "Note", on=False)
		self.assertNotIn("Note", settings.get()["types"])

	# ── opening and membership ────────────────────────────────────────────────

	def test_open_is_idempotent_and_brings_the_records_people(self):
		doc = note(ANA, public=1)
		frappe.get_doc(
			{
				"doctype": "ToDo",
				"allocated_to": BETO,
				"reference_type": "Note",
				"reference_name": doc.name,
				"description": "x",
			}
		).insert(ignore_permissions=True)
		self.as_user(ANA)
		room = api.open_for_record("Note", doc.name)["room"]
		self.assertEqual(api.open_for_record("Note", doc.name)["room"], room)
		self.assertEqual(frappe.db.count("Sala", {"linked_doctype": "Note", "linked_name": doc.name}), 1)
		people = {m["user"]: m for m in rooms.members(room)}
		self.assertEqual(people[ANA]["role"], "Admin")
		self.assertTrue(people[BETO]["auto"])
		self.assertNotIn(CARLA, people)

	def test_a_coworker_who_may_not_change_the_record_cannot_join_alone(self):
		doc = note(ANA, public=1)
		self.as_user(ANA)
		api.open_for_record("Note", doc.name)
		frappe.set_user(CARLA)
		with self.assertRaises(frappe.PermissionError):
			api.open_for_record("Note", doc.name)
		frappe.set_user(DUENO)
		room = api.open_for_record("Note", doc.name)["room"]
		self.assertTrue(access.is_member(room, DUENO))

	def test_nobody_opens_a_room_on_a_record_they_cannot_read(self):
		doc = note(ANA, public=0)
		self.as_user(BETO)
		with self.assertRaises(frappe.PermissionError):
			api.open_for_record("Note", doc.name)
		with self.assertRaises(frappe.PermissionError):
			api.for_record("Note", doc.name)

	# ── the two halves of read ────────────────────────────────────────────────

	def test_a_non_member_is_refused(self):
		doc = note(ANA, public=1)
		self.as_user(ANA)
		room = api.open_for_record("Note", doc.name)["room"]
		message = api.post(room, body="¿Ya llegó la pantalla?")["name"]
		frappe.set_user(CARLA)
		self.assertTrue(access.record_readable("Note", doc.name, CARLA))
		with self.assertRaises(frappe.PermissionError):
			api.read(room)
		with self.assertRaises(frappe.PermissionError):
			api.post(room, body="hola")
		with self.assertRaises(frappe.PermissionError):
			api.add_member(room, CARLA)
		self.assertFalse(frappe.has_permission("Sala", "read", doc=room, user=CARLA))
		self.assertFalse(frappe.has_permission("Sala Mensaje", "read", doc=message, user=CARLA))
		self.assertNotIn(room, frappe.get_list("Sala", pluck="name"))
		self.assertNotIn(message, frappe.get_list("Sala Mensaje", pluck="name"))
		self.assertNotIn(room, [r["name"] for r in api.mine()])

	def test_a_member_without_record_read_is_refused(self):
		doc = note(ANA, public=1)
		self.as_user(ANA)
		room = api.open_for_record("Note", doc.name)["room"]
		api.add_member(room, BETO)
		api.post(room, body="Beto, revisa esto")
		# The note turns private: Beto stays a member but can no longer read the record.
		frappe.set_user("Administrator")
		frappe.db.set_value("Note", doc.name, "public", 0)
		frappe.set_user(BETO)
		self.assertTrue(access.is_member(room, BETO))
		with self.assertRaises(frappe.PermissionError):
			api.read(room)
		with self.assertRaises(frappe.PermissionError):
			api.post(room, body="hola")
		self.assertFalse(frappe.has_permission("Sala", "read", doc=room, user=BETO))
		self.assertEqual([r for r in api.mine() if r["name"] == room], [])

	def test_nobody_is_added_who_cannot_read_the_record(self):
		doc = note(ANA, public=0)
		self.as_user(ANA)
		room = api.open_for_record("Note", doc.name)["room"]
		with self.assertRaises(frappe.PermissionError):
			api.add_member(room, BETO)
		self.assertFalse(access.is_member(room, BETO))

	def test_room_files_follow_the_room(self):
		doc = note(ANA, public=1)
		self.as_user(ANA)
		room = api.open_for_record("Note", doc.name)["room"]
		file = frappe.get_doc(
			{
				"doctype": "File",
				"file_name": "pantalla.png",
				"attached_to_doctype": "Sala",
				"attached_to_name": room,
				"is_private": 1,
				"content": b"\x89PNG fake",
			}
		).insert(ignore_permissions=True)
		posted = api.post(room, files=json.dumps([file.name]))
		self.assertEqual(posted["kind"], "File")
		self.assertEqual(posted["files"][0]["kind"], "image")
		self.assertTrue(frappe.has_permission("File", "read", doc=file.name, user=ANA))
		self.assertFalse(frappe.has_permission("File", "read", doc=file.name, user=CARLA))

	def test_a_message_cannot_carry_someone_elses_file(self):
		doc = note(ANA, public=1)
		self.as_user(ANA)
		room = api.open_for_record("Note", doc.name)["room"]
		frappe.set_user("Administrator")
		other = frappe.get_doc(
			{"doctype": "File", "file_name": "otro.txt", "is_private": 1, "content": b"secret"}
		).insert(ignore_permissions=True)
		frappe.set_user(ANA)
		with self.assertRaises(frappe.ValidationError):
			api.post(room, body="mira", files=json.dumps([other.name]))

	# ── messages, unread, mentions ────────────────────────────────────────────

	def test_post_unread_mentions_and_read(self):
		doc = note(ANA, public=1)
		self.as_user(ANA)
		room = api.open_for_record("Note", doc.name)["room"]
		api.add_member(room, BETO)
		posted = api.post(room, body="@Beto ¿ya llegó?", mentions=json.dumps([BETO, CARLA, ANA]))
		self.assertEqual([m["user"] for m in posted["mentions"]], [BETO])
		self.assertTrue(posted["mine"])
		frappe.set_user(BETO)
		listed = next(r for r in api.mine() if r["name"] == room)
		self.assertEqual(listed["unread"], 1)
		self.assertEqual(listed["preview"], "@Beto ¿ya llegó?")
		self.assertGreaterEqual(api.status()["unread"]["messages"], 1)
		self.assertTrue(
			frappe.db.exists(
				"Notification Log",
				{
					"for_user": BETO,
					"type": "Mention",
					"document_type": "Sala",
					"document_name": room,
					"read": 0,
				},
			)
		)
		self.assertFalse(frappe.db.exists("Notification Log", {"for_user": CARLA, "document_name": room}))
		page = api.read(room)
		self.assertEqual(page["messages"][-1]["body"], "@Beto ¿ya llegó?")
		self.assertFalse(page["messages"][-1]["mine"])
		api.mark_read(room)
		self.assertEqual(next(r for r in api.mine() if r["name"] == room)["unread"], 0)
		self.assertFalse(
			frappe.db.exists(
				"Notification Log",
				{"for_user": BETO, "document_type": "Sala", "document_name": room, "read": 0},
			)
		)

	def test_a_retried_post_is_one_message(self):
		doc = note(ANA, public=1)
		self.as_user(ANA)
		room = api.open_for_record("Note", doc.name)["room"]
		first = api.post(room, body="una vez", client_id="c-1")
		second = api.post(room, body="una vez", client_id="c-1")
		self.assertEqual(first["name"], second["name"])
		self.assertEqual(frappe.db.count("Sala Mensaje", {"sala": room, "client_id": "c-1"}), 1)

	def test_an_empty_message_is_refused(self):
		doc = note(ANA, public=1)
		self.as_user(ANA)
		room = api.open_for_record("Note", doc.name)["room"]
		with self.assertRaises(frappe.ValidationError):
			api.post(room, body="   ")

	def test_messages_on_the_record_timeline_for_members_only(self):
		from crm.api.documentos import _timeline

		doc = note(ANA, public=1)
		self.as_user(ANA)
		room = api.open_for_record("Note", doc.name)["room"]
		api.post(room, body="la pantalla llegó")
		kinds = [e for e in _timeline(frappe.get_doc("Note", doc.name))["events"] if e["kind"] == "sala"]
		self.assertEqual([e["text"] for e in kinds], ["la pantalla llegó"])
		self.assertEqual(kinds[0]["room"], room)
		self.assertTrue(messages.desk_timeline("Note", doc.name))
		frappe.set_user(CARLA)
		self.assertEqual(
			[e for e in _timeline(frappe.get_doc("Note", doc.name))["events"] if e["kind"] == "sala"], []
		)
		self.assertEqual(messages.desk_timeline("Note", doc.name), [])

	def test_the_mention_aviso_opens_the_room(self):
		from crm.avisos import resolve

		doc = note(ANA, public=1)
		self.as_user(ANA)
		room = api.open_for_record("Note", doc.name)["room"]
		api.add_member(room, BETO)
		frappe.set_user(BETO)
		target = resolve.record_target({"doctype": "Sala", "docname": room}, resolve.Access())
		self.assertEqual(target["route"], f"/salas/{room}")
		frappe.set_user(CARLA)
		target = resolve.record_target({"doctype": "Sala", "docname": room}, resolve.Access())
		self.assertFalse(target["route"])
		self.assertTrue(target["reason"])

	# ── leaving, cards, archive ───────────────────────────────────────────────

	def test_who_left_is_not_brought_back_by_the_record(self):
		doc = note(ANA, public=1)
		frappe.get_doc(
			{
				"doctype": "ToDo",
				"allocated_to": BETO,
				"reference_type": "Note",
				"reference_name": doc.name,
				"description": "x",
			}
		).insert(ignore_permissions=True)
		self.as_user(ANA)
		room = api.open_for_record("Note", doc.name)["room"]
		frappe.set_user(BETO)
		api.remove_member(room, BETO)
		self.assertFalse(access.is_member(room, BETO))
		frappe.set_user("Administrator")
		jobs.record_updated(frappe.get_doc("Note", doc.name))
		self.assertFalse(access.is_member(room, BETO))
		frappe.set_user(ANA)
		api.add_member(room, BETO)
		self.assertTrue(access.is_member(room, BETO))

	def test_only_the_admin_takes_someone_out(self):
		doc = note(ANA, public=1)
		self.as_user(ANA)
		room = api.open_for_record("Note", doc.name)["room"]
		api.add_member(room, BETO)
		frappe.set_user("Administrator")
		frappe.db.set_value("Note", doc.name, "public", 1)
		rooms._join(room, CARLA)
		frappe.set_user(BETO)
		with self.assertRaises(frappe.PermissionError):
			api.remove_member(room, CARLA)
		frappe.set_user(ANA)
		api.remove_member(room, CARLA)
		self.assertFalse(access.is_member(room, CARLA))

	def test_a_card_answers_only_its_person(self):
		doc = note(ANA, public=1)
		self.as_user(ANA)
		room = api.open_for_record("Note", doc.name)["room"]
		api.add_member(room, BETO)
		frappe.set_user("Administrator")
		card = frappe.get_doc(
			{
				"doctype": "Sala Mensaje",
				"sala": room,
				"kind": "Card",
				"card": json.dumps(
					{
						"kind": "test",
						"for_user": BETO,
						"summary": "Trae la pantalla",
						"actions": [{"key": "done"}],
					}
				),
			}
		).insert(ignore_permissions=True)
		frappe.set_user(ANA)
		shaped = api.read(room)["messages"][-1]
		self.assertFalse(shaped["card"]["mine"])
		self.assertNotIn("for_user", shaped["card"])
		with self.assertRaises(frappe.PermissionError):
			api.card_action(card.name, "done")
		frappe.set_user(BETO)
		self.assertTrue(api.read(room)["messages"][-1]["card"]["mine"])
		with self.assertRaises(frappe.ValidationError):
			api.card_action(card.name, "other")

	def test_a_room_archives_after_its_record_closes(self):
		configure(days=0)
		doc = note(ANA, public=1)
		self.as_user(ANA)
		room = api.open_for_record("Note", doc.name)["room"]
		frappe.set_user("Administrator")
		self.assertEqual(jobs.archive_closed_rooms(), 0)
		frappe.db.set_value("Note", doc.name, "notify_on_login", 1)
		self.assertEqual(jobs.archive_closed_rooms(), 1)
		self.assertEqual(frappe.db.get_value("Sala", room, "status"), "Archived")
		frappe.set_user(ANA)
		with self.assertRaises(frappe.ValidationError):
			api.post(room, body="hola")
		self.assertIn(room, [r["name"] for r in api.mine("archived")])
		# Opening it from the record brings the same room back.
		self.assertEqual(api.open_for_record("Note", doc.name)["room"], room)
		self.assertEqual(frappe.db.get_value("Sala", room, "status"), "Open")

	def test_a_room_waits_the_owners_delay(self):
		configure(days=7)
		doc = note(ANA, public=1)
		self.as_user(ANA)
		room = api.open_for_record("Note", doc.name)["room"]
		frappe.set_user("Administrator")
		frappe.db.set_value("Note", doc.name, "notify_on_login", 1)
		self.assertEqual(jobs.archive_closed_rooms(), 0)
		self.assertTrue(frappe.db.get_value("Sala", room, "record_closed_since"))
		frappe.db.set_value("Note", doc.name, "notify_on_login", 0)
		jobs.archive_closed_rooms()
		self.assertFalse(frappe.db.get_value("Sala", room, "record_closed_since"))
		self.assertEqual(frappe.db.get_value("Sala", room, "status"), "Open")

	# ── an app's assistant in rooms ──────────────────────────────────────────

	def test_an_apps_assistant_joins_rooms_and_its_cards_answer_only_their_person(self):
		ensure_user(BOT)
		self.enterContext(patch.object(settings, "room_bot", return_value=ASSISTANT))
		doc = note(ANA, public=1)
		self.as_user(ANA)
		room = api.open_for_record("Note", doc.name)["room"]
		self.assertEqual(rooms.bot_users(room), {BOT}, "in every new room, as itself")
		self.assertTrue(next(m for m in rooms.members(room) if m["user"] == BOT)["bot"])
		api.add_member(room, BETO)
		posted = api.post(room, body="@Asistente ¿llegó?", mentions=json.dumps([BOT]))
		self.assertEqual([m["user"] for m in posted["mentions"]], [BOT])
		self.assertFalse(frappe.db.exists("Notification Log", {"for_user": BOT}), "no bell for the assistant")
		frappe.set_user("Administrator")
		card = messages.post_as_bot(
			room,
			card={
				"kind": "test",
				"for_user": BETO,
				"summary": "Trae la pantalla",
				"actions": [
					{"key": "pasar", "label": "Pasar", "pick": "member"},
					{"key": "no", "pick": "text"},
				],
				"ref": {"doctype": "Note", "name": doc.name},
			},
			on_behalf=ANA,
		)
		self.assertEqual([c["name"] for c in messages.cards_about("Note", doc.name)], [card])
		self.assertEqual(
			frappe.db.get_value("Sala Mensaje", card, "sender_name"),
			frappe._("{0} · for {1}").format("Asistente", "Ana"),
		)
		hooks = frappe.get_hooks
		self.enterContext(
			patch.object(
				frappe,
				"get_hooks",
				side_effect=lambda name=None, *a, **k: {"test": ["crm.tests.test_salas.card_handler"]}
				if name == messages.CARD_HOOK
				else hooks(name, *a, **k),
			)
		)
		frappe.set_user(ANA)
		with self.assertRaises(frappe.PermissionError):
			api.card_action(card, "pasar", BETO)  # Ana is not the card's person
		frappe.set_user(BETO)
		with self.assertRaises(frappe.ValidationError):
			api.card_action(card, "pasar", CARLA)  # Carla is not in the room
		with self.assertRaises(frappe.ValidationError):
			api.card_action(card, "no")  # a reason is asked for
		shown = api.card_action(card, "pasar", ANA)["message"]["card"]
		self.assertEqual(
			(shown["answer"]["text"], shown["answer"]["by"], shown["actions"]), (f"pasar:{ANA}", "Beto", [])
		)
		self.assertNotIn("ref", shown)

	def test_the_owner_sets_how_the_assistant_takes_part(self):
		from crm import business_settings

		frappe.set_user(DUENO)
		with patch.object(settings, "room_bot", return_value=None):
			keys = {r["key"] for r in business_settings.curated()}
		self.assertNotIn("crm.salas.asistente_tarjeta", keys, "no app assistant, no rows")
		self.enterContext(patch.object(settings, "room_bot", return_value=ASSISTANT))
		page = api.save_settings(json.dumps({"bot_follows_all": 1}))
		self.assertEqual(
			(page["bot"], page["bot_follows_all"], page["bot_card_first"]), (ASSISTANT, True, False)
		)
		business_settings.set_switch("crm.salas.asistente_tarjeta", 1)
		self.assertTrue(settings.get()["bot_card_first"])

	def test_people_an_app_names_who_confirmed_and_who_is_asked_join_the_room(self):
		ensure_user(BOT)
		hooks = frappe.get_hooks
		extra = {
			settings.SOURCES_HOOK: {
				"Note": {
					"_jefe": {"label": ["Boss"], "people": ["crm.tests.test_salas.note_boss"], "suggest": [1]}
				}
			},
			settings.PRESETS_HOOK: {"Note": ["crm.tests.test_salas.note_preset"]},
		}
		self.enterContext(
			patch.object(
				frappe,
				"get_hooks",
				side_effect=lambda name=None, *a, **k: extra[name] if name in extra else hooks(name, *a, **k),
			)
		)
		self.enterContext(patch.object(settings, "room_bot", return_value=ASSISTANT))

		# the app's preset starts the record type, kept to what Note has
		frappe.set_user(DUENO)
		settings.remove_type("Note")
		page = settings.add_type("Note")
		start = next(row for row in page["types"] if row["doctype"] == "Note")
		self.assertEqual((start["members"], start["closed_values"]), (["owner", "_jefe", "_assign"], ["1"]))
		self.assertIn(("_jefe", "Boss"), [(o["fieldname"], o["label"]) for o in start["member_options"]])
		switch = next(o for o in start["closed_options"] if o["fieldname"] == "notify_on_login")
		self.assertEqual(switch["choices"], [{"value": "1", "label": switch["label"]}], "reads as the switch")
		# a source of an app no longer installed leaves quietly; a field that names nobody still refuses
		kept = settings.save({"types": [{**start, "members": ["owner", "_jefe", "_assign", "_ya_no_esta"]}]})[
			"types"
		][0]["members"]
		self.assertEqual(kept, ["owner", "_jefe", "_assign"])

		# the app's source brings Carla; the assistant that made the note joins only as the assistant
		doc = note(BOT, public=1)
		self.as_user(ANA)
		room = api.open_for_record("Note", doc.name)["room"]
		people = {m["user"]: m for m in rooms.members(room)}
		self.assertTrue(people[CARLA]["auto"])
		self.assertTrue(people[BOT]["bot"])

		# whoever is asked (assigned) joins at once, without a save of the note
		frappe.set_user("Administrator")
		from frappe.desk.form import assign_to

		assign_to.add(
			{"assign_to": [BETO], "doctype": "Note", "name": doc.name, "description": "¿Lo apruebas?"}
		)
		self.assertTrue(access.is_member(room, BETO))

		# who confirmed a submittable record: the one submitting it, then its Version
		company = (
			frappe.db.get_single_value("Global Defaults", "default_company")
			or frappe.get_all("Company", pluck="name")[0]
		)
		# the quotation in the company's own currency, so no exchange rate is looked up
		currency = frappe.get_cached_value("Company", company, "default_currency")
		price_list = frappe.db.get_value(
			"Price List", {"selling": 1, "enabled": 1, "currency": currency}, "name"
		) or (
			frappe.get_doc(
				{
					"doctype": "Price List",
					"price_list_name": f"Salas {currency}",
					"currency": currency,
					"selling": 1,
				}
			)
			.insert(ignore_permissions=True)
			.name
		)
		customer = frappe.get_doc(
			{"doctype": "Customer", "customer_name": "Salas Confirma", "customer_type": "Individual"}
		).insert(ignore_permissions=True)
		group = frappe.db.get_value("Item Group", {"is_group": 0}, "name") or "All Item Groups"
		item = frappe.get_doc(
			{
				"doctype": "Item",
				"item_code": "SALAS-CONFIRMA",
				"item_name": "Salas Confirma",
				"item_group": group,
				"stock_uom": frappe.db.get_value("UOM", {}, "name") or "Nos",
				"is_stock_item": 0,
			}
		).insert(ignore_permissions=True)
		settings.save(
			{
				"types": [
					{
						"doctype": "Quotation",
						"members": ["_confirmed_by"],
						"closed_field": "",
						"closed_values": [],
					}
				]
			}
		)
		quote = frappe.get_doc(
			{
				"doctype": "Quotation",
				"quotation_to": "Customer",
				"party_name": customer.name,
				"company": company,
				"transaction_date": frappe.utils.nowdate(),
				"currency": currency,
				"conversion_rate": 1,
				"selling_price_list": price_list,
				"price_list_currency": currency,
				"plc_conversion_rate": 1,
				"items": [{"item_code": item.name, "qty": 1, "rate": 10}],
			}
		).insert(ignore_permissions=True)
		frappe.set_user(ANA)
		room = api.open_for_record("Quotation", quote.name)["room"]
		self.assertFalse(access.is_member(room, DUENO))
		frappe.set_user(DUENO)
		quote.reload()
		quote.submit()
		self.assertTrue(access.is_member(room, DUENO), "the one confirming joins as it is confirmed")
		frappe.set_user("Administrator")
		# after the fact, from the Version that confirmed it (nobody where the doctype keeps none)
		later = [DUENO] if frappe.get_meta("Quotation").track_changes else []
		self.assertEqual(
			rooms.record_people(frappe.get_doc("Quotation", quote.name), ["_confirmed_by"]), later
		)

	def test_people_from_outside_join_by_the_admin_and_what_goes_to_them_is_handed_over(self):
		from crm.salas import outside

		HANDED.clear()
		tag = frappe.generate_hash(length=5)
		self.addCleanup(lambda: settings.save({"outside_enabled": 0, "workers_direct": 1}))
		self.addCleanup(frappe.set_user, "Administrator")
		hooks = frappe.get_hooks
		sender = {outside.SEND_HOOK: ["crm.tests.test_salas.outside_sender"]}
		self.enterContext(
			patch.object(
				frappe,
				"get_hooks",
				side_effect=lambda name=None, *a, **k: sender[name]
				if name in sender
				else hooks(name, *a, **k),
			)
		)
		frappe.set_user("Administrator")
		ensure_user(COMPRAS, roles=("System Manager", "Sales User", "Purchase User", "HR User"))
		supplier = outside_party(
			"Supplier", f"Refacciones {tag}", phone="+52 667 123 4567", email="ventas@refa.example"
		)
		lead = frappe.get_doc({"doctype": "CRM Lead", "first_name": "Cliente Salas"}).insert(
			ignore_permissions=True
		)
		customer = outside_party(
			"Contact",
			f"Cliente {tag}",
			phone="+52 667 765 4321",
			links=[{"link_doctype": "CRM Lead", "link_name": lead.name}],
		)
		worker = outside_party("Employee", f"Chalán {tag}", phone="6671112233")
		doc = note(ANA, public=1)
		frappe.set_user(COMPRAS)
		room = api.open_for_record("Note", doc.name)["room"]
		api.add_member(room, BETO)
		with self.assertRaises(frappe.PermissionError):
			api.add_outside(
				room, "Supplier", supplier, "WhatsApp", "526671234567"
			)  # off until the owner turns it on
		settings.save({"outside_enabled": 1})
		frappe.set_user(ANA)
		with self.assertRaises(frappe.PermissionError):
			api.add_outside(
				room, "Supplier", supplier, "WhatsApp", "526671234567"
			)  # Ana does not run the room
		frappe.set_user(COMPRAS)
		with self.assertRaises(frappe.ValidationError):
			api.add_outside(
				room, "Supplier", supplier, "WhatsApp", "5299999999"
			)  # not on the supplier's record
		with self.assertRaises(frappe.ValidationError):
			api.add_outside(
				room, "Contact", customer, "WhatsApp", "526677654321"
			)  # customers stay in the inbox
		supplier_contact = frappe.get_all(
			"Dynamic Link",
			filters={"link_doctype": "Supplier", "link_name": supplier, "parenttype": "Contact"},
			pluck="parent",
		)[0]
		with self.assertRaises(frappe.ValidationError):
			api.add_outside(
				room, "Contact", supplier_contact, "WhatsApp", "526671234567"
			)  # a supplier comes in as the supplier, whatever kinds the owner allows
		found = {(c["doctype"], c["name"]) for c in api.outside_candidates(room, tag)}
		self.assertIn(("Supplier", supplier), found)
		self.assertNotIn(("Contact", customer), found)
		listed = api.add_outside(room, "Supplier", supplier, "WhatsApp", "+52 1 667 123 4567")
		listed = api.add_outside(room, "Employee", worker, "WhatsApp", "6671112233")
		refa, chalan = (next(p for p in listed if p["kind"] == kind) for kind in ("Supplier", "Employee"))
		self.assertEqual((refa["hint"], refa["reviewed"]), ("••4567", True))
		self.assertTrue(chalan["reviewed"], "a worker is reviewed until their phone confirms the number")
		self.assertEqual(frappe.db.get_value("Sala Miembro", refa["member"], "address"), "526671234567")
		self.assertNotIn(refa["member"], rooms.active_users(room), "they never read the room")
		frappe.set_user(BETO)
		shown = frappe.get_list(
			"Sala Miembro", filters={"name": refa["member"]}, fields=["name", "address", "pending_address"]
		)
		self.assertFalse(
			any(r.get("address") or r.get("pending_address") for r in shown),
			"a room's reader never reads an outside person's number whole",
		)
		frappe.set_user(COMPRAS)

		# what goes outside: text only, to people of this room, and only through the app that sends
		with self.assertRaises(frappe.ValidationError):
			api.post(room, body="", outside=json.dumps([refa["member"]]))
		with self.assertRaises(frappe.ValidationError):
			api.post(room, body="hola", to_customer=1)  # a note has no customer conversation
		posted = api.post(room, body="¿Tienes la pantalla del A06?", outside=json.dumps([refa["member"]]))
		self.assertEqual(HANDED[-1][1], [(refa["member"], True)])
		self.assertEqual(
			posted["outside"]["people"], [{"name": f"Refacciones {tag}", "state": "review", "reason": ""}]
		)
		frappe.set_user(BETO)
		with self.assertRaises(frappe.PermissionError):
			api.remove_outside(room, refa["member"])  # neither the admin nor who added them

		# the answer lands under their name, tells who asked, and counts as new for the others
		frappe.set_user("Administrator")
		answer = outside.post_from(
			refa["member"], body="Sí, $800", client_id="wa:1", reply_to=posted["name"], mention=COMPRAS
		)
		self.assertEqual(outside.post_from(refa["member"], body="Sí, $800", client_id="wa:1"), answer)
		frappe.set_user(BETO)
		shown = api.read(room)["messages"][-1]
		self.assertEqual(
			(shown["sender_name"], shown["mine"], shown["from_outside"]["channel"], shown["reply_to"]),
			(f"Refacciones {tag}", False, "WhatsApp", posted["name"]),
		)
		self.assertTrue(
			frappe.db.exists(
				"Notification Log", {"for_user": COMPRAS, "document_name": room, "type": "Mention"}
			)
		)

		# a worker's phone sends the code, the admin says yes: reached without review while the owner allows it
		frappe.set_user(COMPRAS)
		with patch.object(outside, "_qr", return_value=None):
			code = api.outside_code(room, chalan["member"])["code"]
		self.assertIsNone(
			outside.propose(f"hola {code}", "523330000000"),
			"a number not on the worker's record proves nothing",
		)
		self.assertFalse(frappe.db.get_value("Sala Miembro", chalan["member"], "pending_address"))
		with self.assertRaises(frappe.ValidationError):
			api.outside_confirm(room, chalan["member"], 1)  # nothing waits
		self.assertIsNone(outside.propose(f"otra vez {code}", "526671112233"), "a code works once")
		with patch.object(outside, "_qr", return_value=None):
			code = api.outside_code(room, chalan["member"])["code"]
		self.assertEqual(outside.propose(f"hola {code}", "+52 1 667 111 2233"), chalan["member"])
		self.assertTrue(
			rules.same_number(
				frappe.db.get_value("Sala Miembro", chalan["member"], "pending_address"), "6671112233"
			)
		)
		listed = api.outside_confirm(room, chalan["member"], 1)
		chalan = next(p for p in listed if p["member"] == chalan["member"])
		self.assertEqual((chalan["confirmed"], chalan["reviewed"]), (True, False))
		self.assertTrue(
			rules.same_number(frappe.db.get_value("Sala Miembro", chalan["member"], "address"), "6671112233")
		)
		api.post(room, body="Trae la pantalla", outside=json.dumps([chalan["member"]]))
		self.assertEqual(HANDED[-1][1], [(chalan["member"], False)])
		settings.save({"workers_direct": 0})
		api.post(room, body="Y el cable", outside=json.dumps([chalan["member"]]))
		self.assertEqual(HANDED[-1][1], [(chalan["member"], True)], "the owner wants review again")

		# taken out: nothing more goes to them and their answers are refused
		api.remove_outside(room, refa["member"])
		with self.assertRaises(frappe.ValidationError):
			api.post(room, body="¿Y la batería?", outside=json.dumps([refa["member"]]))
		with self.assertRaises(frappe.ValidationError):
			outside.post_from(refa["member"], body="sigo aquí")


FIELDS = [
	{"fieldname": "technician", "fieldtype": "Link", "options": "User", "label": "Technician"},
	{"fieldname": "received_by", "fieldtype": "Link", "options": "Employee", "label": "Received By"},
	{"fieldname": "qc_by", "fieldtype": "Link", "options": "User", "label": "Checked By", "read_only": 1},
	{"fieldname": "customer", "fieldtype": "Link", "options": "Customer", "label": "Customer"},
	{
		"fieldname": "status",
		"fieldtype": "Select",
		"options": "Received\nIn Repair\nDelivered\nCancelled",
		"label": "Status",
	},
	{"fieldname": "is_closed", "fieldtype": "Check", "label": "Closed"},
	{"fieldname": "notes", "fieldtype": "Text", "label": "Notes"},
]


class TestSalasRules(TestCase):
	def test_lists_split_and_join(self):
		self.assertEqual(rules.split_list("a, b\nc\n\na"), ["a", "b", "c"])
		self.assertEqual(rules.join_list(["x", "y", "x", ""]), "x\ny")
		self.assertEqual(rules.member_fields("technician\nbad field\n_assign\n1x"), ["technician", "_assign"])

	def test_member_options_come_from_user_and_employee_links(self):
		options = rules.member_field_options(FIELDS)
		names = [o["fieldname"] for o in options]
		self.assertEqual(names[:2], ["_assign", "owner"])
		self.assertIn("technician", names)
		self.assertIn("received_by", names)
		self.assertNotIn("customer", names)
		kinds = {o["fieldname"]: o["kind"] for o in options}
		self.assertEqual(kinds["technician"], "user")
		self.assertEqual(kinds["received_by"], "employee")

	def test_suggestions_are_metadata_only(self):
		# the people it names by choice, not the ones it stamps (qc_by is read-only)
		self.assertEqual(rules.suggested_members(FIELDS), ["_assign", "technician", "received_by"])
		self.assertIn("qc_by", [o["fieldname"] for o in rules.member_field_options(FIELDS)])
		self.assertEqual(rules.suggested_rule(FIELDS), ("status", ["Delivered", "Cancelled"]))
		no_status = [f for f in FIELDS if f["fieldname"] != "status"]
		self.assertEqual(rules.suggested_rule(no_status), ("", []))
		self.assertEqual(rules.suggested_rule(no_status, submittable=True), ("docstatus", ["2"]))
		spanish = [{"fieldname": "status", "fieldtype": "Select", "options": "Abierta\nEntregada\nCancelada"}]
		self.assertEqual(rules.suggested_rule(spanish), ("status", ["Entregada", "Cancelada"]))

	def test_app_sources_who_confirmed_and_presets(self):
		# Frappe merges every app's hook leaf into a list; the last app's value wins
		raw = {
			"_jefe": {"label": ["Boss", "Jefe"], "people": ["app.jefes"], "suggest": [1]},
			"_assign": {"people": ["app.x"]},  # crm's own
			"_comments": {"people": ["app.x"]},  # Frappe's own
			"jefe": {"people": ["app.x"]},  # a real field's name
			"_sin": {"label": ["Sin"]},  # names nobody
		}
		sources = rules.app_sources(raw)
		self.assertEqual(
			sources, [{"fieldname": "_jefe", "label": "Jefe", "people": "app.jefes", "suggest": True}]
		)
		options = rules.member_field_options(FIELDS, submittable=True, sources=sources)
		names = [o["fieldname"] for o in options]
		self.assertEqual(names[:3], ["_assign", "owner", "_confirmed_by"])
		self.assertEqual(names[-1], "_jefe")
		self.assertNotIn("_confirmed_by", [o["fieldname"] for o in rules.member_field_options(FIELDS)])
		self.assertEqual(
			rules.suggested_members(FIELDS, True, sources), ["_assign", "technician", "received_by", "_jefe"]
		)
		# an app's preset keeps only what this site's doctype has
		closed = rules.closed_field_options(FIELDS)
		preset = {
			"members": ["_jefe", "owner", "nope"],
			"closed_field": "status",
			"closed_values": ["Delivered", "Gone"],
		}
		self.assertEqual(
			rules.preset_rule(preset, options, closed),
			{"members": ["_jefe", "owner"], "closed_field": "status", "closed_values": ["Delivered"]},
		)
		self.assertEqual(
			rules.preset_rule({**preset, "closed_field": "nope"}, options, closed)["closed_field"], ""
		)
		self.assertIsNone(rules.preset_rule(None, options, closed))

	def test_closed_options(self):
		options = {o["fieldname"]: o for o in rules.closed_field_options(FIELDS, submittable=True)}
		self.assertEqual(options["docstatus"]["options"], ["2"])
		self.assertEqual(options["status"]["options"], ["Received", "In Repair", "Delivered", "Cancelled"])
		self.assertEqual(options["is_closed"]["options"], ["1"])
		self.assertNotIn("notes", options)

	def test_is_closed(self):
		self.assertTrue(rules.is_closed("Delivered", ["Delivered", "Cancelled"]))
		self.assertFalse(rules.is_closed("In Repair", ["Delivered"]))
		self.assertTrue(rules.is_closed(1, ["1"]))
		self.assertTrue(rules.is_closed(2, ["2"]))
		self.assertFalse(rules.is_closed(None, ["1"]))
		self.assertFalse(rules.is_closed("Delivered", []))

	def test_body_is_cleaned_and_capped(self):
		self.assertEqual(rules.clean_body("  hola\x00\x07 mundo\r\n "), "hola mundo")
		self.assertEqual(rules.clean_body("a\tb\nc"), "a\tb\nc")
		self.assertEqual(len(rules.clean_body("x" * 5000)), rules.BODY_MAX)

	def test_preview(self):
		self.assertEqual(rules.preview("  la\n pantalla  llegó "), "la pantalla llegó")
		self.assertEqual(rules.preview("", files=2), "📎")
		self.assertEqual(rules.preview(""), "")
		long = rules.preview("y" * 300)
		self.assertEqual(len(long), rules.PREVIEW_MAX)
		self.assertTrue(long.endswith("…"))

	def test_mentions_reach_only_other_active_members(self):
		members = {"ana@x", "beto@x", "carla@x"}
		self.assertEqual(
			rules.mention_targets(["beto@x", "zoe@x", "ana@x", "beto@x", 3, "carla@x"], members, "ana@x"),
			["beto@x", "carla@x"],
		)
		self.assertEqual(rules.mention_targets(None, members, "ana@x"), [])

	def test_archive_days_in_range(self):
		self.assertEqual(rules.archive_days("3"), 3)
		self.assertEqual(rules.archive_days(-4), 0)
		self.assertEqual(rules.archive_days(10_000), rules.ARCHIVE_DAYS_MAX)
		self.assertEqual(rules.archive_days("x"), rules.ARCHIVE_DAYS_DEFAULT)

	def test_outside_numbers_addresses_and_review(self):
		self.assertTrue(rules.same_number("+52 1 667 123 4567", "526671234567"))
		self.assertFalse(rules.same_number("123", "123"))
		self.assertTrue(rules.same_number("+34 612 345 678", "612345678"), "a 9-digit national number")
		self.assertFalse(rules.same_number("+34 612 345 678", "+34 612 345 679"))
		self.assertEqual(rules.phone_digits("1234567"), "")
		self.assertEqual(rules.number_tail("34612345678"), "4612345678")
		self.assertEqual(rules.number_tail("61234567"), "61234567")
		self.assertEqual(rules.clean_address("Email", " Ventas@Refa.MX "), "ventas@refa.mx")
		self.assertEqual(rules.clean_address("Email", "no es correo"), "")
		self.assertEqual(rules.masked_address("Email", "ventas@refa.mx"), "ve•••@refa.mx")
		self.assertTrue(rules.outside_reviewed("Supplier", "WhatsApp", True, True))
		self.assertTrue(rules.outside_reviewed("Employee", "WhatsApp", False, True))
		self.assertTrue(rules.outside_reviewed("Employee", "WhatsApp", True, False))
		self.assertFalse(rules.outside_reviewed("Employee", "WhatsApp", True, True))
		code = rules.new_outside_code(lambda chars: chars[0])
		self.assertEqual(rules.outside_codes(f"Mi WhatsApp. Código: {code.lower()}"), [code])
		self.assertEqual(rules.outside_codes("SLA-AAAAAA SL-AAAAA"), [])

	def test_file_kind(self):
		self.assertEqual(rules.file_kind("foto.JPG"), "image")
		self.assertEqual(rules.file_kind("nota.webm", "audio/webm"), "audio")
		self.assertEqual(rules.file_kind("clip.mov"), "video")
		self.assertEqual(rules.file_kind("factura.pdf"), "file")
		self.assertEqual(rules.file_kind("sin-extension"), "file")
