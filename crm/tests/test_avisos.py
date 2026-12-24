"""Avisos stream: own rows only, grouping, mark/undo, mute, targets and the gate."""

import json
from unittest import TestCase
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

import frappe
from frappe.custom.doctype.property_setter.property_setter import make_property_setter
from frappe.tests import IntegrationTestCase
from frappe.utils import add_to_date, now_datetime

from crm.api import avisos as api
from crm.avisos import kinds, resolve, stream
from crm.avisos_routes import is_avisos_path

ANA = "avisos-ana@example.invalid"

BETO = "avisos-beto@example.invalid"

WEB = "avisos-web@example.invalid"


def ensure_user(email, user_type="System User"):
	if not frappe.db.exists("User", email):
		frappe.get_doc(
			{
				"doctype": "User",
				"email": email,
				"first_name": email.split("@")[0],
				"send_welcome_email": 0,
				"user_type": user_type,
				"roles": [{"role": "Sales User"}] if user_type == "System User" else [],
			}
		).insert(ignore_permissions=True)
	return email


def log(user, subject, type="Alert", doctype=None, docname=None, read=0, link=None):
	doc = frappe.get_doc(
		{
			"doctype": "Notification Log",
			"for_user": user,
			"type": type,
			"subject": subject,
			"document_type": doctype,
			"document_name": docname,
			"link": link,
			"read": read,
		}
	)
	doc.flags.ignore_permissions = True
	doc.db_insert()
	return doc.name


def crm_notes(user, count, read=0, type="WhatsApp", seconds_ago=0):
	"""Bulk CRM Notification rows, newest first; WhatsApp rows here bind no message."""
	now = now_datetime()
	values = []
	for index in range(count):
		stamp = add_to_date(now, seconds=-(seconds_ago + index))
		values.append(
			(
				frappe.generate_hash(length=12),
				stamp,
				stamp,
				"Administrator",
				"Administrator",
				0,
				type,
				user,
				read,
				"Aviso sin acceso",
				"WhatsApp Message",
				"WAM-NOT-THERE",
			)
		)
	frappe.db.bulk_insert(
		"CRM Notification",
		fields=[
			"name",
			"creation",
			"modified",
			"owner",
			"modified_by",
			"docstatus",
			"type",
			"to_user",
			"read",
			"notification_text",
			"notification_type_doctype",
			"notification_type_doc",
		],
		values=values,
	)


class TestAvisos(IntegrationTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		frappe.set_user("Administrator")
		ensure_user(ANA)
		ensure_user(BETO)
		ensure_user(WEB, "Website User")

	def setUp(self):
		frappe.set_user("Administrator")
		frappe.db.delete("Notification Log", {"for_user": ["in", [ANA, BETO, "Administrator"]]})
		if frappe.db.table_exists("CRM Notification"):
			frappe.db.delete("CRM Notification", {"to_user": ["in", [ANA, BETO]]})
		for user in (ANA, BETO):
			frappe.defaults.clear_user_default(stream.PREFS_DEFAULT, user)
		self.todo = frappe.get_doc(
			{"doctype": "ToDo", "description": "Llamar a Juan", "allocated_to": ANA, "owner": ANA}
		).insert(ignore_permissions=True)
		self.private = frappe.get_doc(
			{"doctype": "ToDo", "description": "Privado de Beto", "allocated_to": BETO, "owner": BETO}
		).insert(ignore_permissions=True)

	def tearDown(self):
		frappe.set_user("Administrator")

	def group(self, data, category):
		return [g for g in data["groups"] if g["category"] == category]

	def test_repeats_collapse_and_quiet_system_alerts_skip_the_badge(self):
		for count in (651, 652, 653):
			log(ANA, f"{count} every-tick job(s) run without failure logging")
		log(ANA, "Ana te mencionó", "Mention", "ToDo", self.todo.name)
		log(ANA, "Ana te mencionó otra vez", "Mention", "ToDo", self.todo.name)
		frappe.set_user(ANA)
		data = api.get_stream()
		system = self.group(data, "system")
		direct = self.group(data, "direct")
		self.assertEqual([g["count"] for g in system], [3])
		self.assertEqual([g["count"] for g in direct], [2])
		self.assertEqual(direct[0]["title"], "Ana te mencionó otra vez")
		self.assertEqual(data["badge"], 1)  # system is «List only» by default
		self.assertEqual(api.get_badge()["count"], 1)
		self.assertEqual(data["counts"]["system"], 1)

	def test_only_own_rows_are_listed_or_written(self):
		mine = log(ANA, "Para Ana", doctype="ToDo", docname=self.todo.name)
		theirs = log(BETO, "Para Beto", doctype="ToDo", docname=self.private.name)
		frappe.set_user("Administrator")
		self.assertEqual(api.get_stream()["groups"], [])
		frappe.set_user(ANA)
		keys = [g["key"] for g in api.get_stream()["groups"]]
		self.assertEqual(len(keys), 1)
		api.mark_read(category="all")
		self.assertEqual(frappe.db.get_value("Notification Log", mine, "read"), 1)
		self.assertEqual(frappe.db.get_value("Notification Log", theirs, "read"), 0)
		# Undo cannot reach another person's rows either.
		frappe.db.set_value("Notification Log", theirs, "read", 1)
		api.mark_unread(native=[theirs, mine])
		self.assertEqual(frappe.db.get_value("Notification Log", mine, "read"), 0)
		self.assertEqual(frappe.db.get_value("Notification Log", theirs, "read"), 1)

	def test_mark_group_read_then_undo_restores_exactly_those_rows(self):
		a = log(ANA, "POS sale did not post: S-1", doctype="ToDo", docname=self.todo.name)
		b = log(ANA, "POS sale did not post: S-1", doctype="ToDo", docname=self.todo.name)
		other = log(ANA, "Otro aviso", "Mention")
		frappe.set_user(ANA)
		alerts = self.group(api.get_stream(), "alerts")
		result = api.mark_read(keys=[alerts[0]["key"]])
		self.assertEqual(sorted(result["native"]), sorted([a, b]))
		self.assertEqual(frappe.db.get_value("Notification Log", other, "read"), 0)
		self.assertEqual(self.group(api.get_stream(view="history"), "alerts")[0]["count"], 2)
		api.mark_unread(native=result["native"], crm=result["crm"])
		self.assertEqual(frappe.db.get_value("Notification Log", a, "read"), 0)
		# A forged key matches nothing.
		self.assertEqual(api.mark_read(keys=["direct|native|Mention|User|x"])["native"], [])

	def test_marking_by_the_streams_row_names_writes_only_those_without_a_scan(self):
		a = log(ANA, "POS sale did not post: S-1", doctype="ToDo", docname=self.todo.name)
		b = log(ANA, "POS sale did not post: S-1", doctype="ToDo", docname=self.todo.name)
		other = log(ANA, "Otro aviso", "Mention")
		theirs = log(BETO, "Para Beto", doctype="ToDo", docname=self.private.name)
		frappe.set_user(ANA)
		group = self.group(api.get_stream(), "alerts")[0]
		self.assertEqual(sorted(group["names"]["native"]), sorted([a, b]))
		self.assertEqual(group["names"]["crm"], [])
		# A forged name of someone else's row is not written.
		names = {"native": [*group["names"]["native"], theirs], "crm": []}
		queries = []
		sql = frappe.db.sql

		def counted(query, *args, **kwargs):
			queries.append(str(query))
			return sql(query, *args, **kwargs)

		with patch.object(frappe.db, "sql", counted), patch("frappe.publish_realtime") as published:
			result = api.mark_read(
				keys=json.dumps([group["key"]]), names=json.dumps(names), request_id="tap-1"
			)
		self.assertEqual(sorted(result["native"]), sorted([a, b]))
		self.assertEqual(frappe.db.get_value("Notification Log", other, "read"), 0)
		self.assertEqual(frappe.db.get_value("Notification Log", theirs, "read"), 0)
		# By name: no scan of every unread row and no lock, whatever the reader has waiting.
		self.assertLessEqual(len(queries), 6, queries)
		self.assertFalse([q for q in queries if "for update" in q.lower()])
		# The writer's tab skips its own echo by this id.
		published.assert_called_once_with(
			"avisos_changed", {"request_id": "tap-1"}, user=ANA, after_commit=True
		)
		self.assertEqual(api.mark_read(names={"native": [a, b], "crm": []})["native"], [])
		api.mark_unread(native=result["native"], crm=result["crm"], request_id="tap-2")
		self.assertEqual(frappe.db.get_value("Notification Log", a, "read"), 0)
		self.assertEqual(frappe.db.get_value("Notification Log", b, "read"), 0)

	def test_a_capped_scan_or_history_sends_no_row_names(self):
		for index in range(3):
			log(ANA, f"Stock Balance report {index} is ready", doctype="ToDo", docname=self.todo.name)
		frappe.set_user(ANA)
		with patch.object(stream, "SCAN_LIMIT", 2):
			data = api.get_stream()
		self.assertTrue(data["capped"])
		self.assertTrue(data["groups"])
		self.assertFalse([g for g in data["groups"] if "names" in g])
		api.mark_read(category="all")
		self.assertFalse([g for g in api.get_stream(view="history")["groups"] if "names" in g])

	def test_mute_moves_a_kind_out_of_the_inbox_and_badge(self):
		log(ANA, "Stock Balance report is ready", doctype="ToDo", docname=self.todo.name)
		log(ANA, "Te asignaron", "Assignment", "ToDo", self.todo.name)
		frappe.set_user(ANA)
		data = api.get_stream()
		alert = self.group(data, "alerts")[0]
		direct = self.group(data, "direct")[0]
		self.assertTrue(alert["mutable"])
		self.assertFalse(direct["mutable"])
		with self.assertRaises(frappe.ValidationError):
			api.set_muted(direct["kind"], 1)
		api.set_muted(alert["kind"], 1)
		data = api.get_stream()
		self.assertEqual(self.group(data, "alerts"), [])
		self.assertEqual(data["badge"], 1)
		muted = api.get_stream(view="muted")
		self.assertEqual([g["key"] for g in muted["groups"]], [alert["key"]])
		self.assertEqual([k["kind"] for k in muted["muted_kinds"]], [alert["kind"]])
		api.set_muted(alert["kind"], 0)
		self.assertEqual(len(self.group(api.get_stream(), "alerts")), 1)

	def test_preferences_change_the_badge(self):
		log(ANA, "Te asignaron", "Assignment", "ToDo", self.todo.name)
		log(ANA, "Algo del sistema")
		frappe.set_user(ANA)
		api.save_preferences({"direct": "quiet", "system": "badge"})
		self.assertEqual(api.get_badge()["count"], 1)
		prefs = api.save_preferences('{"system": "off", "direct": "off"}')
		self.assertEqual(prefs["categories"]["direct"], "quiet")
		self.assertEqual(api.get_badge()["count"], 0)
		self.assertEqual(self.group(api.get_stream(view="muted"), "system")[0]["count"], 1)

	def test_targets_are_reauthorized_with_a_reason_instead_of_a_dead_link(self):
		log(ANA, "Tuyo", "Mention", "ToDo", self.todo.name)
		log(ANA, "De Beto", "Mention", "ToDo", self.private.name)
		log(ANA, "Borrado", "Mention", "ToDo", "TODO-DOES-NOT-EXIST")
		log(ANA, "Sin registro", "Alert")
		log(ANA, "Con enlace", "Alert", link="/app/scheduled-job-log")
		frappe.set_user(ANA)
		targets = {g["title"]: g["target"] for g in api.get_stream()["groups"]}
		# The Pendientes page when that module is on for the reader (doco installed), else Desk.
		pendientes = resolve.Access().module("pendientes")
		self.assertEqual(
			targets["Tuyo"]["route"], f"/pendientes/todo/{self.todo.name}" if pendientes else None
		)
		self.assertEqual(targets["Tuyo"]["desk"], f"/app/todo/{self.todo.name}")
		for title in ("De Beto", "Borrado", "Sin registro"):
			with self.subTest(title=title):
				self.assertIsNone(targets[title]["route"])
				self.assertIsNone(targets[title]["desk"])
				self.assertTrue(targets[title]["reason"])
		self.assertEqual(targets["Con enlace"]["desk"], "/app/scheduled-job-log")

	def test_crm_mentions_join_the_same_stream(self):
		if not frappe.db.table_exists("CRM Notification"):
			self.skipTest("CRM Notification is not installed")
		note = frappe.get_doc(
			{
				"doctype": "CRM Notification",
				"from_user": BETO,
				"to_user": ANA,
				"type": "Mention",
				"notification_text": "<b>Beto</b> te mencionó",
				"reference_doctype": "ToDo",
				"reference_name": self.todo.name,
			}
		).insert(ignore_permissions=True)
		frappe.set_user(ANA)
		direct = self.group(api.get_stream(), "direct")
		self.assertEqual(direct[0]["source"], "crm")
		# Re-worded in the reader's language around the record's title.
		self.assertEqual(
			direct[0]["title"], f"{frappe.utils.get_fullname(BETO)} mentioned you in «Llamar a Juan»"
		)
		result = api.mark_read(keys=[direct[0]["key"]])
		self.assertEqual(result["crm"], [note.name])
		self.assertEqual(frappe.db.get_value("CRM Notification", note.name, "read"), 1)

	def protected_title(self, prop, value):
		"""A readable CRM Organization whose title field is then masked or levelled."""
		frappe.set_user("Administrator")
		point = "avisos_title_" + frappe.generate_hash(length=8)
		frappe.db.savepoint(point)

		def restore():
			frappe.set_user("Administrator")
			frappe.db.rollback(save_point=point)
			frappe.clear_cache(doctype="CRM Organization")

		self.addCleanup(restore)
		for setting, setting_value, fieldtype in (
			("autoname", "hash", "Data"),
			("title_field", "organization_name", "Data"),
		):
			make_property_setter(
				"CRM Organization", None, setting, setting_value, fieldtype, for_doctype=True
			)
		frappe.clear_cache(doctype="CRM Organization")
		name = "avisos-org-" + frappe.generate_hash(length=12)
		organization = frappe.get_doc(
			{"doctype": "CRM Organization", "organization_name": "Título privado " + name, "currency": "USD"}
		).insert(set_name=name, ignore_permissions=True)
		log(ANA, "Te mencionaron en la empresa", "Mention", "CRM Organization", organization.name)
		frappe.set_user(ANA)
		label = self.group(api.get_stream(), "direct")[0]["target"]["label"]
		self.assertEqual(label, organization.organization_name)
		frappe.set_user("Administrator")
		make_property_setter(
			"CRM Organization", "organization_name", prop, value, "Check" if prop == "mask" else "Int"
		)
		frappe.clear_cache(doctype="CRM Organization")
		frappe.set_user(ANA)
		self.assertTrue(frappe.has_permission("CRM Organization", "read", organization.name))
		return organization

	def assert_title_withheld(self, organization):
		frappe.db.value_cache.clear()
		data = api.get_stream()
		target = self.group(data, "direct")[0]["target"]
		self.assertEqual(target["label"], organization.name)
		self.assertTrue(target["route"] or target["desk"])
		self.assertNotIn(organization.organization_name, frappe.as_json(data))

	def test_masked_title_field_is_not_disclosed_as_the_record_label(self):
		self.assert_title_withheld(self.protected_title("mask", 1))

	def test_title_field_above_the_readers_level_is_not_disclosed(self):
		self.assert_title_withheld(self.protected_title("permlevel", 9))

	def test_rejected_rows_cannot_bury_older_direct_work(self):
		if not frappe.db.table_exists("CRM Notification"):
			self.skipTest("CRM Notification is not installed")
		for user in (ANA, "Administrator"):
			with self.subTest(user=user):
				frappe.set_user("Administrator")
				frappe.db.delete("CRM Notification", {"to_user": user})
				crm_notes(user, stream.UNREAD_LIMIT + 5)
				crm_notes(user, 1, type="Mention", seconds_ago=3600)
				frappe.set_user(user)
				data = api.get_stream()
				self.assertEqual([g["type"] for g in self.group(data, "direct")], ["Mention"])
				self.assertEqual(data["counts"]["direct"], 1)
				self.assertEqual(data["badge"], 1)
				self.assertEqual(api.get_badge()["count"], 1)
				frappe.set_user("Administrator")
				frappe.db.delete("CRM Notification", {"to_user": user})

	def test_rejected_history_rows_cannot_hide_older_read_work(self):
		if not frappe.db.table_exists("CRM Notification"):
			self.skipTest("CRM Notification is not installed")
		crm_notes(ANA, stream.HISTORY_LIMIT + 5, read=1)
		crm_notes(ANA, 1, read=1, type="Assignment", seconds_ago=3600)
		frappe.set_user(ANA)
		history = api.get_stream(view="history")
		self.assertEqual([g["type"] for g in self.group(history, "direct")], ["Assignment"])

	def test_gate_refuses_guests_and_website_users(self):
		frappe.set_user(WEB)
		self.assertFalse(api.check_avisos_permission())
		self.assertFalse(api.get_capabilities()["enabled"])
		with self.assertRaises(frappe.PermissionError):
			api.get_stream()
		frappe.set_user(ANA)
		self.assertTrue(api.get_capabilities()["enabled"])


def row(**values):
	base = {"source": "native", "name": "N1", "type": "Alert", "title": "", "doctype": None, "docname": None}
	base.update(values)
	return base


class TestAvisosKinds(TestCase):
	def test_categories(self):
		self.assertEqual(kinds.category(row(type="Mention")), "direct")
		self.assertEqual(kinds.category(row(type="Assignment", doctype="ToDo", docname="T")), "direct")
		self.assertEqual(kinds.category(row(source="crm", type="Task")), "direct")
		self.assertEqual(kinds.category(row(source="crm", type="WhatsApp")), "messages")
		self.assertEqual(kinds.category(row(source="crm", type="Form")), "messages")
		self.assertEqual(kinds.category(row(doctype="Sales Order", docname="SO-1")), "alerts")
		self.assertEqual(kinds.category(row(link="/app/scan-task")), "alerts")
		self.assertEqual(kinds.category(row()), "system")
		self.assertEqual(kinds.category(row(type="Energy Point")), "system")

	def test_repeating_system_alerts_fold_into_one_group(self):
		first = row(title="651 every-tick job(s) run without failure logging")
		second = row(name="N2", title="12 every-tick job(s) run without failure logging")
		self.assertEqual(kinds.group_key(first), kinds.group_key(second))
		drift = row(title="💱 Valor de trato desfasado en 38 tratos — Centro: 20, Norte: 18. Revisar: D-1")
		drift2 = row(name="N3", title="💱 Valor de trato desfasado en 451 tratos — Centro: 400. Revisar: D-9")
		self.assertEqual(kinds.group_key(drift), kinds.group_key(drift2))
		self.assertNotEqual(kinds.group_key(first), kinds.group_key(drift))

	def test_alerts_group_per_record_and_kind(self):
		a = row(title="POS sale did not post: SINV-1", doctype="POS Ledger", docname="L1")
		b = row(name="N2", title="POS sale did not post: SINV-1", doctype="POS Ledger", docname="L1")
		c = row(name="N3", title="POS sale did not post: SINV-2", doctype="POS Ledger", docname="L2")
		self.assertEqual(kinds.group_key(a), kinds.group_key(b))
		self.assertNotEqual(kinds.group_key(a), kinds.group_key(c))
		self.assertEqual(kinds.kind_key(a), kinds.kind_key(c))

	def test_the_same_notice_on_records_named_only_by_id_is_one_line(self):
		text = "Social Post {}: Auto-cancelada por falta de aprobación a tiempo: ZTest autocancel"
		a = row(title=text.format("SP-09771"), doctype="Social Post", docname="SP-09771")
		b = row(name="N2", title=text.format("SP-09772"), doctype="Social Post", docname="SP-09772")
		c = row(
			name="N3",
			title="Social Post SP-09773: Auto-cancelada por falta de aprobación a tiempo: Otra",
			doctype="Social Post",
			docname="SP-09773",
		)
		self.assertEqual(kinds.group_key(a), kinds.group_key(b))
		# A different subject is a different line.
		self.assertNotEqual(kinds.group_key(a), kinds.group_key(c))

	def test_direct_without_record_stays_alone(self):
		a = row(type="Mention", name="M1")
		b = row(type="Mention", name="M2")
		self.assertNotEqual(kinds.group_key(a), kinds.group_key(b))

	def test_whatsapp_groups_per_conversation(self):
		a = row(source="crm", type="WhatsApp", doctype="CRM Deal", docname="D1", name="C1")
		b = row(source="crm", type="WhatsApp", doctype="CRM Deal", docname="D1", name="C2")
		c = row(source="crm", type="WhatsApp", doctype="CRM Deal", docname="D2", name="C3")
		self.assertEqual(kinds.group_key(a), kinds.group_key(b))
		self.assertNotEqual(kinds.group_key(a), kinds.group_key(c))

	def test_separator_in_record_name_cannot_forge_a_category(self):
		key = kinds.group_key(row(doctype="ToDo", docname="x|direct", title="t"))
		self.assertEqual(kinds.key_category(key), "alerts")
		self.assertIsNone(kinds.key_category("evil|native|Alert"))

	def test_prefs_normalize_and_never_hide_direct(self):
		prefs = kinds.normalize_prefs(
			{
				"categories": {"direct": "off", "system": "badge", "bogus": "badge", "alerts": "loud"},
				"muted": ["direct|native|Mention||", "system|native|Alert||x", "system|native|Alert||x", 5],
			}
		)
		self.assertEqual(prefs["categories"]["direct"], "quiet")
		self.assertEqual(prefs["categories"]["system"], "badge")
		self.assertEqual(prefs["categories"]["alerts"], "badge")
		self.assertNotIn("bogus", prefs["categories"])
		self.assertEqual(prefs["muted"], ["system|native|Alert||x"])
		self.assertEqual(kinds.normalize_prefs(None)["categories"], kinds.DEFAULT_MODES)

	def test_visibility(self):
		prefs = kinds.normalize_prefs({"muted": ["alerts|native|Alert|SO|x"]})
		self.assertEqual(kinds.visibility("alerts", "alerts|native|Alert|SO|x", prefs), "off")
		self.assertEqual(kinds.visibility("system", "system|native|Alert||y", prefs), "quiet")
		self.assertEqual(kinds.visibility("direct", "direct|native|Mention||", prefs), "badge")

	def test_plain_text_never_keeps_markup(self):
		self.assertEqual(kinds.plain("<b>Hola</b> &amp; <script>x</script>adiós"), "Hola & x adiós")
		self.assertEqual(kinds.plain("abcdef", limit=4), "abc…")

	def test_kind_label(self):
		self.assertEqual(kinds.kind_label("system|native|Alert||# every-tick"), "# every-tick")
		self.assertEqual(kinds.kind_label("messages|crm|WhatsApp|CRM Deal|"), "WhatsApp · CRM Deal")


class TestAvisosPaths(TestCase):
	def test_avisos_and_legacy_notifications_are_neutral(self):
		for path in (
			"/crm/avisos",
			"/crm/avisos?view=history",
			"/crm/notifications",
			"/crm/avisos/",
			# «Avisos del asistente» (doco assistant/ronda): every staff account, each its own part
			"/crm/asistente/avisos",
			# the door of «Tienes mensajes de clientes sin ver»: a técnico without Ventas opens it too
			"/crm/sin-ver",
		):
			with self.subTest(path=path):
				self.assertTrue(is_avisos_path(path))

	def test_other_paths_are_not(self):
		for path in (
			"/crm",
			"/crm/avisos/extra",
			"/crm/avisos-x",
			"//evil.invalid/crm/avisos",
			"https://evil.invalid/crm/avisos",
			"/crm/avisos\\evil",
			"/crm/asistente/herramientas",
			None,
		):
			with self.subTest(path=path):
				self.assertFalse(is_avisos_path(path))


# Subjects seen on doco prod and doco-mirror, one per producer that writes a
# Notification Log without a record, and the tool that settles each.
RECORDLESS_NOTICES = {
	"⏰ Factura global 2026-08 NO emitida: 422 venta(s) público general ($157,091.00) "
	"[PEND-GLOBAL Grupo Doco 2026-09-16]": "contador_global",
	"📅 Opinión de cumplimiento (propia y de proveedores clave) — vence HOY (2026-10-05) "
	"[CAL opinion_32d 2026-10-05 T-0 Grupo Doco]": "contador_obligaciones",
	"DOF 2026-08-28: 3 aviso(s) fiscal(es) relevantes [DOF-DIGEST 2026-08-28 n3]": "contador_obligaciones",
	"⚙ DOF: cambia un dato del motor fiscal o una regla": "contador_obligaciones",
	"⚠ Buzón tributario sin verificar — Grupo Doco [C0 Grupo Doco buzon-sin-verificar 2026-09-13]": (
		"contador_cartera"
	),
	"⚠ Opinión de cumplimiento sin verificar (propia) — Grupo Doco "
	"[C0 Grupo Doco opinion-sin-verificar 2026-09-13]": "contador_cartera",
	"⚠ 2 proveedor(es) clave sin opinión verificada — Grupo Doco "
	"[C0 Grupo Doco proveedores-sin-opinion 2026-08]": "contador_cartera",
	"⚠ Periodo vencido sin declarar: Grupo Doco [CSD Grupo Doco 2026-09-27]": "contador_declaracion",
	"Recordatorio día 15: la declaración de Grupo Doco 2026-07 aún no está pagada.": "contador_declaracion",
	"Recordatorio vence hoy 2026-08-18: la declaración de Grupo Doco 2026-07 aún no está pagada.": (
		"contador_declaracion"
	),
	"⚖ Conciliación 2026-08 Grupo Doco: revisar libros vs SAT": "contador_cfdis",
	"REP pendientes 2026-09 [PEND-REP Grupo Doco 2026-10-01]": "contador_pendientes",
	"Vigencias [VIGENCIA 2026-W40]": "contador_credenciales",
	"Tope RESICO [RESICO-CLIFF Grupo Doco 2026 80]": "contador_regimen",
	"Deriva del cierre [DERIVA Grupo Doco 2026-08 IVA]": "contador_cierre",
	"Plataformas [PLAT-17 Grupo Doco 2026-10-01]": "contador_plataforma",
	"Cancelación pendiente [CANCELPEND 0000-AAAA 2026-10-01]": "contador_cfdis",
	"Higiene CRM: 39 trato(s) con pendientes — Casa Matriz: 39": "ventas_hygiene",
	"Higiene CRM: 4 de tus tratos con pendientes — sin propietario: 4": "ventas_hygiene",
	"💱 Valor de trato desfasado en 38 tratos — Casa Matriz: 38. Revisar: CRM-DEAL-2026-00248, "
	"CRM-DEAL-2026-00390 (+30 más). El valor se corrige al guardar el trato.": "ventas_drift",
	"💱 Valor desfasado en 12 de tus tratos: CRM-DEAL-2026-00390. El valor se corrige al guardar el trato.": (
		"ventas_drift"
	),
	"6 every-tick job(s) run without failure logging": "desk_dark_jobs",
	"412 errors in 15 min": "desk_error_log",
	"2 scheduled job type(s) failing every run": "desk_failed_jobs",
	"30 scheduled job failures in 60 min": "desk_failed_jobs",
	"Scheduler last logged 45 min ago": "desk_job_log",
	"marcoantonioponcevaldez@gmail.com just impersonated as you. They will be able to see": (
		"desk_impersonation"
	),
}


class TestAvisosNotices(TestCase):
	def test_every_recordless_producer_maps_to_its_tool(self):
		for subject, key in RECORDLESS_NOTICES.items():
			with self.subTest(subject=subject):
				self.assertEqual(kinds.notice(subject), key)

	def test_record_notices_keep_their_record(self):
		for subject in (
			"Anticipo pendiente de facturar — RO-00202",
			"Nuevo pedido de tienda SAL-ORD-2026-00024 — total 950",
			"Mañana: Jennifer 14-22, Andrés descansa",
			"Se te asignó una tarea de conteo en Almacén: SCT-202608-4984",
		):
			with self.subTest(subject=subject):
				self.assertIsNone(kinds.notice(subject))

	def test_worker_text_drops_internal_tags_and_the_mail_hold_note(self):
		self.assertEqual(
			kinds.display(
				"📅 Opinión de cumplimiento — vence HOY (2026-10-05) [CAL opinion_32d 2026-10-05 T-0 Grupo Doco]"
			),
			"📅 Opinión de cumplimiento — vence HOY (2026-10-05)",
		)
		self.assertEqual(
			kinds.display(
				"Avisar equipo listo<p>La notificación está disponible aquí. Su copia por correo no se envió: "
				'el correo de Muelle está reservado. <a href="/app/email-account">Conectar</a></p>'
			),
			"Avisar equipo listo",
		)
		# Brackets that are content stay.
		for text in ("Batería [iPhone 12] lista", "Nota [NUEVO]", "Pedido [A]"):
			self.assertEqual(kinds.display(text), text)

	def test_a_drift_digest_lists_its_deals_once_in_order(self):
		self.assertEqual(
			kinds.deal_names(
				"Revisar: CRM-DEAL-2026-00248, CRM-DEAL-2026-00390, CRM-DEAL-2026-00248 (+30 más)"
			),
			["CRM-DEAL-2026-00248", "CRM-DEAL-2026-00390"],
		)

	def test_a_subject_that_opens_with_its_doctype_reads_in_words(self):
		es = {"Social Post": "Publicación"}.get
		title = "Social Post SP-09771: Auto-cancelada por falta de aprobación a tiempo"
		# The post's ID stays on its record; the list reads the subject in words.
		self.assertEqual(
			kinds.doctype_in_words(title, "Social Post", es),
			"Publicación: Auto-cancelada por falta de aprobación a tiempo",
		)
		self.assertEqual(kinds.doctype_in_words("Social Post SP-09771", "Social Post", es), "Publicación")
		# Only the record's own DocType at the very start; no translation, no change.
		self.assertEqual(kinds.doctype_in_words("Nuevo Social Post", "Social Post", es), "Nuevo Social Post")
		self.assertEqual(kinds.doctype_in_words(title, "CRM Deal", es), title)
		self.assertEqual(kinds.doctype_in_words(title, "Social Post", lambda text: text), title)
		self.assertEqual(kinds.doctype_in_words("", "Social Post", es), "")


class TestAssignmentRemovals(TestCase):
	"""crm/api/todo.py froze the removal text in the actor's language (English on most sites)."""

	EN_TASK = "Your assignment on task Dar seguimiento has been removed by Administrator"
	ES_TASK = "Administrator te quitó la asignación de la tarea Dar seguimiento"

	def test_removals_are_recognised_in_either_language(self):
		self.assertTrue(
			kinds.is_removal("Your assignment on CRM Task 1079 has been removed by Administrator")
		)
		self.assertTrue(kinds.is_removal(None, f"<span>{self.EN_TASK}</span>"))
		self.assertTrue(kinds.is_removal(self.ES_TASK))
		self.assertTrue(kinds.is_removal("Tu tarea de CRM Deal CRM-DEAL-1 ha sido eliminada por Ana"))
		self.assertFalse(kinds.is_removal("Ana assigned a new task Llamar to you", "Ana te asignó «Llamar»"))

	def test_parts_name_what_was_taken_and_who_took_it(self):
		self.assertEqual(kinds.removal_parts(self.EN_TASK), ("Dar seguimiento", "Administrator", True))
		self.assertEqual(kinds.removal_parts(self.ES_TASK), ("Dar seguimiento", "Administrator", True))
		self.assertEqual(
			kinds.removal_parts("Your assignment on deal Juan Pérez has been removed by Ana"),
			("Juan Pérez", "Ana", False),
		)
		self.assertEqual(
			kinds.removal_parts("Ana te quitó la asignación de trato Juan Pérez"),
			("Juan Pérez", "Ana", False),
		)
		# doco's es_MX catalog words it differently; es-MX readers get this text.
		mx = "Administrator eliminó su asignación en la tarea Dar seguimiento"
		self.assertTrue(kinds.is_removal(mx))
		self.assertEqual(kinds.removal_parts(mx), ("Dar seguimiento", "Administrator", True))
		self.assertEqual(
			kinds.removal_parts("Ana eliminó su asignación en trato Juan Pérez"), ("Juan Pérez", "Ana", False)
		)
		self.assertIsNone(kinds.removal_parts("Ana assigned a new task Llamar to you"))

	def test_removals_are_quiet_news_folded_per_actor(self):
		a = row(
			source="crm", type="Assignment", removed=True, doctype="CRM Deal", docname="D1", from_user="x"
		)
		b = row(
			source="crm",
			name="N2",
			type="Assignment",
			removed=True,
			doctype="CRM Deal",
			docname="D2",
			from_user="x",
		)
		c = row(
			source="crm",
			name="N3",
			type="Assignment",
			removed=True,
			doctype="CRM Deal",
			docname="D3",
			from_user="y",
		)
		self.assertEqual(kinds.category(a), "system")
		self.assertEqual(kinds.visibility("system", kinds.kind_key(a), kinds.normalize_prefs({})), "quiet")
		self.assertEqual(kinds.group_key(a), kinds.group_key(b))
		self.assertNotEqual(kinds.group_key(a), kinds.group_key(c))
		assigned = row(source="crm", type="Assignment", doctype="CRM Deal", docname="D1", from_user="x")
		self.assertEqual(kinds.category(assigned), "direct")


NO_RECORD = "This aviso has no linked record. Mark it as read when you have handled it."


def opens(target):
	return bool(target["route"] or target["href"] or target["desk"])


class TestAvisosResolve(IntegrationTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		frappe.set_user("Administrator")
		ensure_user(ANA)
		ensure_user(BETO)

	def setUp(self):
		frappe.set_user("Administrator")
		frappe.db.delete("Notification Log", {"for_user": ["in", [ANA, BETO, "Administrator"]]})
		if frappe.db.table_exists("CRM Notification"):
			frappe.db.delete("CRM Notification", {"to_user": ["in", [ANA, BETO, "Administrator"]]})
		for user in (ANA, BETO, "Administrator"):
			frappe.defaults.clear_user_default(stream.PREFS_DEFAULT, user)

	def tearDown(self):
		frappe.set_user("Administrator")

	def targets(self, user):
		frappe.set_user(user)
		data = api.get_stream(limit=100)
		frappe.set_user("Administrator")
		return {g["title"]: g for g in data["groups"]}

	def one(self, user, title):
		"""The group a test wrote; site fixtures may notify the same user about other things."""
		return self.targets(user)[title]

	def test_a_bank_login_notice_opens_bancos_only_while_syncfy_runs(self):
		"""Syncfy retired: off, a login's old notice says so instead of routing to its page."""
		group = {"doctype": "Syncfy Connection", "docname": "SYF-1", "title": "BBVA"}
		with (
			patch.object(frappe.db, "exists", return_value=True),
			patch.object(resolve, "_readable", return_value=True),
			patch.object(resolve, "record_label", return_value="BBVA"),
			patch.object(resolve.Access, "module", return_value=True),
		):
			with patch.object(resolve.Access, "syncfy", return_value=False):
				off = resolve.record_target(group, resolve.Access())
			with patch.object(resolve.Access, "syncfy", return_value=True):
				on = resolve.record_target(group, resolve.Access())
		self.assertFalse(opens(off))
		self.assertIn("Syncfy is no longer used", off["reason"])
		self.assertEqual(on["route"], "/bancos/conexion/SYF-1")

	def test_every_notice_names_a_known_tool(self):
		self.assertLessEqual({key for _pattern, key in kinds.NOTICES}, set(resolve.TOOLS))

	def test_every_recordless_producer_opens_somewhere_for_someone_who_may(self):
		fiscal = "erpnext_mexico_compliance" in frappe.get_installed_apps()
		marketing = "doco_marketing" in frappe.get_installed_apps()
		for subject, key in RECORDLESS_NOTICES.items():
			frappe.db.delete("Notification Log", {"for_user": "Administrator"})
			log("Administrator", subject)
			group = self.one("Administrator", kinds.display(subject, 240))
			target = group["target"]
			with self.subTest(subject=subject):
				self.assertNotEqual(target["reason"], NO_RECORD)
				if key.startswith("contador_") and not fiscal:
					self.assertFalse(opens(target))
					self.assertTrue(target["reason"])
				elif key == "ventas_hygiene" and not marketing:
					self.assertTrue(target["reason"])
				else:
					self.assertTrue(opens(target), target)
					self.assertTrue(target["action"])
				# Internal dedupe tags never reach the worker.
				self.assertNotIn("[", group["title"])

	def test_a_tool_the_reader_cannot_open_is_a_reason_not_a_link(self):
		# A Sales User: no fiscal role, no Error Log read.
		for subject in (
			"⏰ Factura global 2026-08 NO emitida: 422 venta(s) [PEND-GLOBAL Grupo Doco 2026-09-16]",
			"412 errors in 15 min",
		):
			log(ANA, subject)
		groups = self.targets(ANA)
		for title in ("⏰ Factura global 2026-08 NO emitida: 422 venta(s)", "412 errors in 15 min"):
			group = groups[title]
			with self.subTest(title=title):
				self.assertFalse(opens(group["target"]))
				self.assertIn("cannot open", group["target"]["reason"])

	def test_the_contador_tool_carries_the_global_invoice_page(self):
		if "erpnext_mexico_compliance" not in frappe.get_installed_apps():
			self.skipTest("Contador is not installed")
		log("Administrator", "⏰ Factura global 2026-08 NO emitida [PEND-GLOBAL Grupo Doco 2026-09-16]")
		group = self.one("Administrator", "⏰ Factura global 2026-08 NO emitida")
		self.assertEqual(group["target"]["href"], "/contador/global")
		self.assertEqual(group["target"]["where"], "Contador")

	def test_a_drift_digest_lists_exactly_its_deals(self):
		subject = (
			"💱 Valor de trato desfasado en 38 tratos — Casa Matriz: 38. Revisar: CRM-DEAL-2026-00248, "
			"CRM-DEAL-2026-00390 (+30 más). El valor se corrige al guardar el trato."
		)
		log("Administrator", subject)
		group = self.one("Administrator", subject)
		url = urlsplit(group["target"]["route"])
		self.assertEqual(url.path, "/deals")
		self.assertEqual(
			parse_qs(url.query),
			{"report": ["avisos"], "deal": ["CRM-DEAL-2026-00248", "CRM-DEAL-2026-00390"]},
		)

	def test_tomorrows_shift_opens_the_agenda_day_or_its_desk_view(self):
		log(ANA, "Mañana: Jennifer 14-22", link="/app/asistencia?v=turnos")
		group = self.one(ANA, "Mañana: Jennifer 14-22")
		target = group["target"]
		self.assertTrue(opens(target))
		if target["route"]:
			query = parse_qs(urlsplit(target["route"]).query)
			self.assertEqual(query["view"], ["day"])
			self.assertEqual(query["cal"], ["Event,Turno"])
		else:
			self.assertEqual(target["desk"], "/app/asistencia?v=turnos")

	def crm_task(self, title="Avisar equipo listo"):
		task = frappe.get_doc({"doctype": "CRM Task", "title": title, "status": "Todo"})
		task.insert(ignore_permissions=True)
		return task

	def test_a_task_assignment_reads_as_the_task_and_opens_it(self):
		if not frappe.db.table_exists("CRM Notification"):
			self.skipTest("CRM Notification is not installed")
		task = self.crm_task()
		frappe.get_doc(
			{
				"doctype": "CRM Notification",
				"from_user": BETO,
				"to_user": "Administrator",
				"type": "Assignment",
				"notification_text": f"<b>Beto</b> assigned a new task {task.title} to you",
				"message": f"Beto assigned a CRM Task {task.name} to you",
				"notification_type_doctype": "CRM Task",
				"notification_type_doc": task.name,
			}
		).insert(ignore_permissions=True)
		full_name = frappe.utils.get_fullname(BETO)
		group = self.one("Administrator", f"{full_name} assigned you «Avisar equipo listo»")
		self.assertNotIn(f"CRM Task {task.name}", frappe.as_json(group))
		self.assertEqual(group["doctype"], "CRM Task")
		target = group["target"]
		self.assertTrue(opens(target))
		self.assertEqual(target["label"], "Avisar equipo listo")
		if target["route"]:
			self.assertEqual(target["route"], f"/pendientes/crm-task/{task.name}")

	def removal(self, task, who=BETO, stored_by="Administrator"):
		"""The row crm/api/todo.py stored when ``stored_by`` (in English) took ``task`` off the reader."""
		return frappe.get_doc(
			{
				"doctype": "CRM Notification",
				"from_user": who,
				"to_user": "Administrator",
				"type": "Assignment",
				"notification_text": f"<span>Your assignment on task <span>{task.title}</span>"
				f" has been removed by <span>{stored_by}</span></span>",
				"message": f"Your assignment on CRM Task {task.name} has been removed by {stored_by}",
				"notification_type_doctype": "CRM Task",
				"notification_type_doc": task.name,
			}
		).insert(ignore_permissions=True)

	def test_a_pendiente_reads_as_its_first_line_never_markup_or_hash(self):
		todo = frappe.get_doc(
			{
				"doctype": "ToDo",
				"description": '<div class="ql-editor read-mode"><p>Llamar &amp; confirmar</p><p>- [ ] cable</p></div>',
				"allocated_to": "Administrator",
			}
		).insert(ignore_permissions=True)
		self.assertEqual(resolve.record_label("ToDo", todo.name), "Llamar & confirmar")
		todo.db_set("description", "Solo texto")
		self.assertEqual(resolve.record_label("ToDo", todo.name), "Solo texto")
		todo.delete(ignore_permissions=True)

	def in_spanish(self):
		lang = frappe.local.lang
		frappe.local.lang = "es-MX"
		self.addCleanup(setattr, frappe.local, "lang", lang)

	def translate(self, source, text):
		"""A site Translation for es-MX, so the label does not hang on how fresh a bench's compiled catalogue is."""
		translation = frappe.get_doc(
			{"doctype": "Translation", "language": "es-MX", "source_text": source, "translated_text": text}
		).insert(ignore_permissions=True)
		self.addCleanup(
			frappe.delete_doc, "Translation", translation.name, ignore_permissions=True, force=True
		)

	def test_a_select_title_reads_as_its_translated_option_never_the_stored_key(self):
		# Comment titles itself by the Select `comment_type`, as Scan Task does by `task_type`.
		self.translate("Info", "Aviso F6")
		todo = frappe.get_doc({"doctype": "ToDo", "description": "Con nota"}).insert(ignore_permissions=True)
		comment = todo.add_comment("Info", "Pedí precios")
		self.in_spanish()
		self.assertEqual(resolve.record_label("Comment", comment.name), "Aviso F6")

	def test_a_scan_task_assignment_names_the_task_kind_in_spanish(self):
		if not frappe.db.exists("DocType", "Scan Task"):
			self.skipTest("scanner_kit is not installed")
		# doco's es_MX catalogue says «count» → «Conteo»; a test bench may carry an older compiled one.
		self.translate("count", "Conteo")
		task = frappe.new_doc("Scan Task")
		task.update({"name": "SCT-F6-LABEL", "task_type": "count", "status": "Open"})
		task.db_insert()
		self.in_spanish()
		self.assertEqual(resolve.record_label("Scan Task", task.name), "Conteo")

	def test_a_removed_assignment_reads_in_the_readers_words_and_never_asks_for_action(self):
		if not frappe.db.table_exists("CRM Notification"):
			self.skipTest("CRM Notification is not installed")
		self.removal(self.crm_task("Dar seguimiento"))
		full_name = frappe.utils.get_fullname(BETO)
		group = self.one("Administrator", f"{full_name} took you off the task «Dar seguimiento»")
		self.assertEqual(group["category"], "system")
		self.assertEqual(group["visibility"], "quiet")
		self.assertEqual(group["body"], "")
		self.assertNotIn("CRM Task", frappe.as_json({k: group[k] for k in ("title", "body")}))
		self.assertNotIn("removed", group["title"])
		frappe.set_user("Administrator")
		self.assertEqual(stream.stream(view="inbox", limit=100)["badge"], 0)
		actionable = stream.stream(view="inbox", limit=100, actionable=True)["groups"]
		self.assertFalse([g for g in actionable if g.get("removed")])

	def test_removals_by_one_person_fold_into_one_line(self):
		if not frappe.db.table_exists("CRM Notification"):
			self.skipTest("CRM Notification is not installed")
		self.removal(self.crm_task("Llamar"))
		self.removal(self.crm_task("Mandar cotización"))
		full_name = frappe.utils.get_fullname(BETO)
		group = self.one("Administrator", f"{full_name} took you off 2 assignments")
		self.assertEqual(group["count"], 2)

	def test_the_admin_user_reads_as_the_system_and_ids_as_no_one(self):
		self.assertEqual(stream._full_name("Administrator"), frappe._("System"))
		self.assertEqual(stream._full_name(""), "")
		self.assertNotEqual(stream._full_name(BETO), BETO)

	def guest_assignment(self, task, actor):
		"""The row a public form submission stored before the actor was written in the reader's language: sender Guest, actor «Guest» or «Form «…»» in the visitor's language."""
		return frappe.get_doc(
			{
				"doctype": "CRM Notification",
				"from_user": "Guest",
				"to_user": "Administrator",
				"type": "Assignment",
				"notification_text": f"<span>{actor}</span> le asignó una nueva tarea {task.title}",
				"message": f"{actor} le asignó CRM Task {task.name}",
				"notification_type_doctype": "CRM Task",
				"notification_type_doc": task.name,
			}
		).insert(ignore_permissions=True)

	def test_a_public_form_assignment_names_the_visitor_or_the_form_never_guest(self):
		if not frappe.db.table_exists("CRM Notification"):
			self.skipTest("CRM Notification is not installed")
		self.assertEqual(stream._full_name("Guest"), frappe._("A visitor"))
		self.guest_assignment(self.crm_task("Llamar al visitante"), "Guest")
		self.guest_assignment(self.crm_task("Contestar el formulario"), "Form «Contact us»")
		titles = self.targets("Administrator")
		visitor = frappe._("{0} assigned you «{1}»").format(frappe._("A visitor"), "Llamar al visitante")
		form = frappe._("{0} assigned you «{1}»").format(
			frappe._("Form «{0}»").format("Contact us"), "Contestar el formulario"
		)
		self.assertIn(visitor, titles)
		self.assertIn(form, titles)
		for title in (visitor, form):
			self.assertNotIn("Guest", title)
			# The stored message names the record by ID: never repeated as the body.
			self.assertEqual(titles[title]["body"], "")

	def test_a_stored_guest_actor_is_reworded_when_no_record_label_is_known(self):
		group = {"from_user": "Guest", "title": "Guest le asignó una nueva tarea Prospecto"}
		out = {"from_name": stream._actor_name(group)}
		self.assertEqual(
			stream._reworded(group["title"], group, out),
			f"{frappe._('A visitor')} le asignó una nueva tarea Prospecto",
		)
		group = {"from_user": "Guest", "title": "Form «Contact us» le asignó prospecto Ana"}
		out = {"from_name": stream._actor_name(group)}
		self.assertEqual(
			stream._reworded(group["title"], group, out),
			f"{frappe._('Form «{0}»').format('Contact us')} le asignó prospecto Ana",
		)

	def test_a_return_request_is_named_by_its_reason_not_the_order_id(self):
		title = "Solicitud de devolución — pedido SAL-ORD-2026-00019 (equivocado)"
		reworded = stream._reworded(title, {"from_user": None, "title": title}, {"from_name": ""})
		self.assertEqual(reworded, frappe._("Return request: {0}").format("equivocado"))
		self.assertNotIn("SAL-ORD", reworded)

	def test_frappes_assignment_mail_line_is_not_repeated_as_the_body(self):
		doc = frappe.get_doc(
			{
				"doctype": "Notification Log",
				"for_user": ANA,
				"from_user": BETO,
				"type": "Assignment",
				"subject": "Beto assigned a new task CRM Lead CRM-LEAD-2026-00291 to you",
				"email_content": "Assignment for CRM Lead CRM-LEAD-2026-00291",
			}
		)
		doc.flags.ignore_permissions = True
		doc.db_insert()
		frappe.set_user(ANA)
		groups = api.get_stream(limit=100)["groups"]
		frappe.set_user("Administrator")
		self.assertTrue(groups)
		self.assertFalse([g for g in groups if "Assignment for" in g["body"]])

	def test_a_workshop_follow_up_opens_its_order_only_when_readable(self):
		task = self.crm_task()
		group = {
			"doctype": "CRM Task",
			"docname": task.name,
			"title": "Avisar equipo listo",
			"category": "direct",
		}
		with (
			patch.object(resolve, "_task_source", return_value=("Repair Order", "RO-00202")),
			patch.object(resolve.Access, "app", return_value=True),
		):
			readable = {"CRM Task": True, "Repair Order": True}
			with patch.object(resolve, "_readable", side_effect=lambda dt, _name: readable[dt]):
				target = resolve.target(group, resolve.Access())
				self.assertEqual(target["href"], "/taller/orders/RO-00202")
				self.assertEqual(target["where"], "Taller")
				readable["Repair Order"] = False
				target = resolve.target(group, resolve.Access())
				# No Repair Order read: the task itself, never the order.
				self.assertIsNone(target["href"])
				self.assertNotIn("RO-00202", frappe.as_json(target))
				self.assertTrue(target["route"] or target["desk"])

	def test_a_vacation_request_opens_its_review_in_asistencia(self):
		# Frappe's Assignment notice names the Leave Application; its decide screen is
		# Asistencia → Vacaciones, never the raw HRMS form.
		group = {
			"doctype": "Leave Application",
			"docname": "HR-LAP-2026-00001",
			"title": "Ana te asignó «Revisar vacaciones»",
			"category": "direct",
		}
		with (
			patch.object(resolve, "_readable", return_value=True),
			patch.object(resolve, "record_label", return_value="Ana López"),
			patch.object(resolve.frappe.db, "exists", return_value=True),
		):
			target = resolve.target(group, resolve.Access())
		self.assertEqual(target["desk"], "/app/asistencia?v=ausencias&request=HR-LAP-2026-00001")
		self.assertEqual(target["where"], "Asistencia")
		self.assertTrue(target["action"])
		with (
			patch.object(resolve, "_readable", return_value=False),
			patch.object(resolve.frappe.db, "exists", return_value=True),
		):
			refused = resolve.target(group, resolve.Access())
		self.assertFalse(opens(refused))
		self.assertTrue(refused["reason"])

	def test_unmapped_records_open_their_desk_form_and_unreadable_ones_explain(self):
		todo = frappe.get_doc(
			{"doctype": "ToDo", "description": "De Beto", "allocated_to": BETO, "owner": BETO}
		).insert(ignore_permissions=True)
		log(ANA, "Nota interna de Beto", "Mention", "ToDo", todo.name)
		log("Administrator", "Stock Balance report is ready.", doctype="Report", docname="Stock Balance")
		beto = self.one(ANA, "Nota interna de Beto")
		self.assertFalse(opens(beto["target"]))
		self.assertTrue(beto["target"]["reason"])
		report = self.one("Administrator", "Stock Balance report is ready.")
		self.assertEqual(report["target"]["desk"], "/app/report/Stock%20Balance")
		self.assertEqual(report["target"]["where"], "Desk")

	def test_an_event_opens_its_day_in_the_agenda_or_desk(self):
		event = frappe.get_doc(
			{
				"doctype": "Event",
				"subject": "Cambio de precio",
				"starts_on": "2026-10-09 10:00:00",
				"event_type": "Private",
			}
		).insert(ignore_permissions=True)
		log("Administrator", "Te asignaron un evento", "Assignment", "Event", event.name)
		group = self.one("Administrator", "Te asignaron un evento")
		target = group["target"]
		self.assertTrue(opens(target))
		if target["route"]:
			query = parse_qs(urlsplit(target["route"]).query)
			self.assertEqual(query["date"], ["2026-10-09"])
			self.assertEqual(query["event"], [f"Event:{event.name}"])

	def test_an_expense_claim_opens_in_gastos_for_whoever_reads_it(self):
		# «Ana aprobó tu gasto», «Te reembolsamos…»: the employee's claim record in Gastos.
		group = {
			"doctype": "Expense Claim",
			"docname": "HR-EXP-2026-00001",
			"title": "Ana aprobó tu gasto de $300.00",
		}
		gastos = {"on": True}
		with (
			patch.object(resolve.frappe.db, "exists", return_value=True),
			patch.object(resolve, "_readable", return_value=True),
			patch.object(resolve, "record_label", return_value="HR-EXP-2026-00001"),
			patch.object(
				resolve.Access,
				"module",
				autospec=True,
				side_effect=lambda _access, key: key == "gastos" and gastos["on"],
			),
		):
			target = resolve.target(group, resolve.Access())
			self.assertEqual(target["route"], "/gastos/gasto/HR-EXP-2026-00001")
			self.assertEqual(target["where"], "Gastos")
			self.assertEqual(target["desk"], "/app/expense-claim/HR-EXP-2026-00001")
			gastos["on"] = False
			target = resolve.target(group, resolve.Access())
			# Without Gastos the claim's own form is the way to settle it.
			self.assertIsNone(target["route"])
			self.assertEqual(target["desk"], "/app/expense-claim/HR-EXP-2026-00001")
