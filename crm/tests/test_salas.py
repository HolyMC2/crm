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

ASSISTANT = {"user": BOT, "name": "Asistente"}


def card_handler(message, card, action, user, value=None):
	"""A stand-in app's card handler (`salas_card_handlers`): answers with what was tapped."""
	return {"answer": f"{action}:{value or ''}", "actions": []}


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

	def test_file_kind(self):
		self.assertEqual(rules.file_kind("foto.JPG"), "image")
		self.assertEqual(rules.file_kind("nota.webm", "audio/webm"), "audio")
		self.assertEqual(rules.file_kind("clip.mov"), "video")
		self.assertEqual(rules.file_kind("factura.pdf"), "file")
		self.assertEqual(rules.file_kind("sin-extension"), "file")
