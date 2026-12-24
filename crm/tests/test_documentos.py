"""Documentos engine (Shell Wave D): paths, module gates, lists, records, permissions."""

import json
import re
from pathlib import Path
from types import SimpleNamespace
from unittest import TestCase, skipIf
from unittest.mock import patch

from crm.documentos_routes import is_documentos_path, is_inventario_path

try:
	import frappe
	from frappe import _
	from frappe.tests import IntegrationTestCase
	from frappe.utils import add_days, flt, nowdate

	from crm.api import documentos, documentos_compras
	from crm.api import documentos_ventas as ventas

	HAS_FRAPPE = True
except ImportError:  # bench-free run
	HAS_FRAPPE = False
	IntegrationTestCase = TestCase


class TestDocumentosPaths(TestCase):
	def test_hub_lists_records_and_floor(self):
		for path in (
			"/crm/documentos",
			"/crm/documentos/",
			"/crm/documentos/facturas?estado=vencidas",
			"/crm/documentos/facturas/ACC-SINV-2026-00001",
			"/crm/documentos/facturas/nuevo",
			"/crm/documentos/tipo/Journal%20Entry",
			"/crm/documentos/tipo/Journal%20Entry/ACC-JV-1",
		):
			with self.subTest(path=path):
				self.assertTrue(is_documentos_path(path))
		for path in ("/crm/inventario", "/crm/inventario/movimientos", "/crm/inventario/ajustes/MAT-RECO-1"):
			with self.subTest(path=path):
				self.assertTrue(is_inventario_path(path))

	def test_gate_rejects_other_and_external_paths(self):
		for path in (
			"/crm",
			"/crm/documentosx",
			"/crm/documentos/a/b/c",
			"/crm/documentos/tipo/a/b/c",
			"//evil.invalid/crm/documentos",
			"https://evil.invalid/crm/documentos",
			"/crm/documentos\\evil",
			None,
		):
			with self.subTest(path=path):
				self.assertFalse(is_documentos_path(path))
				self.assertFalse(is_inventario_path(path))


ROLE = "Documentos Test Reader"


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
@skipIf(not HAS_FRAPPE, "Frappe is not installed")
class TestDocumentosWords(TestCase):
	def test_a_yes_no_select_reads_si_or_no_never_n(self):
		df = frappe._dict(fieldtype="Select", options="N\nY")
		self.assertEqual(documentos._yes_no(df, "N"), frappe._("No"))
		self.assertEqual(documentos._yes_no(df, "Y"), frappe._("Yes"))
		self.assertIsNone(documentos._yes_no(frappe._dict(options="Draft\nPaid"), "Paid"))
		self.assertIsNone(documentos._yes_no(frappe._dict(options="No\nYes\nMaybe"), "No"))


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestDocumentosRandomNames(TestCase):
	def test_hash_uuid_and_random_rule_are_random_names_and_series_are_not(self):
		meta = frappe._dict
		self.assertTrue(documentos._random_name(meta(autoname="hash")))
		self.assertTrue(documentos._random_name(meta(autoname="UUID")))
		self.assertTrue(documentos._random_name(meta(autoname="", naming_rule="Random")))
		self.assertFalse(documentos._random_name(meta(autoname="naming_series:")))
		self.assertFalse(documentos._random_name(meta(autoname="field:title")))
		self.assertFalse(documentos._random_name(meta(autoname=None)))


class TestDocumentosAccess(IntegrationTestCase):
	"""A non-manager reads only what Frappe grants; blocked modules close their doctypes."""

	def setUp(self):
		frappe.set_user("Administrator")
		if not frappe.db.exists("Role", ROLE):
			frappe.get_doc({"doctype": "Role", "role_name": ROLE, "desk_access": 1}).insert(
				ignore_permissions=True
			)
		self.email = "documentos-reader@example.com"
		if not frappe.db.exists("User", self.email):
			frappe.get_doc(
				{
					"doctype": "User",
					"email": self.email,
					"first_name": "Lectora",
					"last_name": "Documentos",
					"send_welcome_email": 0,
					"user_type": "System User",
				}
			).insert(ignore_permissions=True)
		user = frappe.get_doc("User", self.email)
		user.set("roles", [])
		user.append("roles", {"role": ROLE})
		user.set("block_modules", [])
		user.save(ignore_permissions=True)

	def tearDown(self):
		frappe.set_user("Administrator")

	def _grant(self, doctype):
		from frappe.permissions import add_permission

		add_permission(doctype, ROLE, 0)
		frappe.clear_cache(doctype=doctype)

	def test_a_user_without_document_permissions_gets_both_modules_off_with_a_reason(self):
		frappe.set_user(self.email)
		for key in ("documentos", "inventario"):
			answer = documentos.get_capabilities(key)
			self.assertFalse(answer["enabled"], key)
			self.assertTrue(answer["reason"])
		# Every desk user reads Note («Desk User»); Email Account is the System Manager's only.
		with self.assertRaises(frappe.PermissionError):
			documentos.rows("Email Account")

	def test_reads_exactly_what_frappe_grants(self):
		self._grant("Note")
		frappe.set_user(self.email)
		self.assertTrue(documentos.readable("Note"))
		self.assertFalse(documentos.readable("User Permission"))
		self.assertFalse(documentos.readable("Has Role"))  # child table
		self.assertFalse(documentos.readable("System Settings"))  # single
		with self.assertRaises(frappe.PermissionError):
			documentos.rows("User Permission")

	def test_a_blocked_module_closes_its_doctypes(self):
		self._grant("Note")
		module = frappe.get_meta("Note").module
		user = frappe.get_doc("User", self.email)
		user.append("block_modules", {"module": module})
		user.save(ignore_permissions=True)
		frappe.set_user(self.email)
		self.assertFalse(documentos.readable("Note"))
		self.assertNotIn("Note", [row["doctype"] for row in documentos.doctypes("Note")])

	def test_floor_rows_record_and_activity_with_full_names(self):
		self._grant("Note")
		frappe.set_user("Administrator")
		note = frappe.get_doc({"doctype": "Note", "title": "Pedido especial de Ana", "public": 1}).insert()
		frappe.get_doc(
			{
				"doctype": "Comment",
				"comment_type": "Comment",
				"reference_doctype": "Note",
				"reference_name": note.name,
				"content": "<p>Llamar el lunes</p>",
				"comment_email": self.email,
			}
		).insert(ignore_permissions=True)
		frappe.db.set_value("Comment", {"reference_name": note.name}, "owner", self.email)
		frappe.set_user(self.email)
		page = documentos.rows("Note", search="especial de")
		names = [row["name"] for row in page["rows"]]
		self.assertIn(note.name, names)
		row = next(r for r in page["rows"] if r["name"] == note.name)
		self.assertEqual(row["title"], "Pedido especial de Ana")
		bundle = documentos.record("Note", note.name)
		self.assertEqual(bundle["header"]["title"], "Pedido especial de Ana")
		# Note names by hash: the header says so and the app bar leaves the name out.
		self.assertTrue(bundle["header"]["random_name"])
		self.assertIn("comment", bundle["actions"])
		comments = [e for e in bundle["activity"]["events"] if e["kind"] == "comment"]
		self.assertEqual(comments[0]["who"], "Lectora Documentos")
		self.assertEqual(comments[0]["text"].strip(), "Llamar el lunes")
		for event in bundle["activity"]["events"]:
			self.assertNotIn("@", event["who"])

	def test_the_floor_reads_a_doctype_from_its_meta_and_counts_its_facets(self):
		# ToDo on the floor: no draft (never confirmed), its status words for the chips, the
		# row's cells (priority, the linked doctype) and the facets Desk lists or filters on.
		self._grant("ToDo")
		frappe.set_user("Administrator")
		mark = "floor-facets-" + frappe.generate_hash(length=6)
		for status, priority in (("Open", "High"), ("Open", "Low"), ("Closed", "High")):
			frappe.get_doc(
				{
					"doctype": "ToDo",
					"description": f"{mark} {priority}",
					"status": status,
					"priority": priority,
					"allocated_to": "Administrator",
					"reference_type": "Note",
				}
			).insert(ignore_permissions=True)
		frappe.set_user(self.email)
		meta = documentos.floor("ToDo")
		self.assertFalse(meta["submittable"])
		self.assertEqual([o["value"] for o in meta["status"]], ["Open", "Closed", "Cancelled"])
		self.assertEqual(meta["date"]["fieldname"], "date")
		columns = {c["fieldname"]: c for c in meta["columns"]}
		self.assertIn("priority", columns)
		self.assertEqual(columns["priority"]["choices"]["High"], _("High"))
		self.assertEqual(columns["reference_type"]["options"], "DocType")
		# The title, status and date are the row's own: never a cell too.
		self.assertNotIn("status", columns)
		self.assertNotIn("description", columns)
		facets = [f["fieldname"] for f in meta["facets"]]
		self.assertEqual(facets[0], "status")
		self.assertIn("priority", facets)
		self.assertIn("allocated_to", facets)

		page = documentos.rows("ToDo", search=mark)
		self.assertFalse(page["submittable"])
		self.assertEqual(len(page["rows"]), 3)
		row = page["rows"][0]
		self.assertEqual(row["titles"]["reference_type"], "Note")

		scope = [["ToDo", "description", "like", f"%{mark}%"]]
		counted = documentos.facets(
			"ToDo", fields={"status": scope, "priority": [*scope, ["status", "=", "Open"]]}
		)
		by_status = {v["value"]: v["count"] for v in counted["status"]["values"]}
		self.assertEqual(by_status, {"Open": 2, "Closed": 1})
		self.assertEqual([v["label"] for v in counted["status"]["values"]], [_("Open"), _("Closed")])
		# Priority within the other filters (open ones only): High 1, Low 1.
		by_priority = {v["value"]: v["count"] for v in counted["priority"]["values"]}
		self.assertEqual(by_priority, {"High": 1, "Low": 1})
		self.assertFalse(counted["priority"]["more"])
		with self.assertRaises(frappe.ValidationError):
			documentos.facets("ToDo", fields={"description": scope})
		with self.assertRaises(frappe.PermissionError):
			documentos.facets("User Permission", fields={"user": []})
		with self.assertRaises(frappe.PermissionError):
			documentos.floor("User Permission")

	def test_a_reader_opens_a_record_without_a_message_for_each_action_it_lacks(self):
		# Asking which actions are allowed is a question, not a refusal: no «no tiene acceso» toast.
		self._grant("Note")
		frappe.set_user("Administrator")
		note = frappe.get_doc({"doctype": "Note", "title": "Solo lectura", "public": 1}).insert()
		frappe.set_user(self.email)
		frappe.clear_messages()
		actions = documentos.record("Note", note.name)["actions"]
		self.assertFalse(actions["edit"]["allowed"])
		self.assertFalse(actions["delete"]["allowed"])
		self.assertEqual(frappe.local.message_log, [])

	def test_a_status_label_is_a_status_event_and_other_info_stays_info(self):
		self._grant("Note")
		frappe.set_user("Administrator")
		note = frappe.get_doc({"doctype": "Note", "title": "Estado de Ana", "public": 1}).insert()
		note.add_comment("Label", "To Bill")
		note.add_comment("Info", "Pedí precios al proveedor")
		frappe.set_user(self.email)
		events = documentos.record("Note", note.name)["activity"]["events"]
		by_text = {e["text"]: e["kind"] for e in events if e.get("text")}
		self.assertEqual(by_text.get("To Bill"), "status")
		self.assertEqual(by_text.get("Pedí precios al proveedor"), "info")

	def test_counts_and_order_are_validated(self):
		frappe.set_user("Administrator")
		counts = documentos.counts("Note", {"todos": None, "publicas": [["public", "=", 1]]})
		self.assertEqual(set(counts), {"todos", "publicas"})
		self.assertGreaterEqual(counts["todos"], counts["publicas"])
		# An unknown or injected sort falls back to the default instead of reaching SQL.
		documentos.rows("Note", order_by="name; drop table x")
		documentos.rows("Note", order_by="nonexistent desc")

	# ── D1.2: editing, tools ──

	def test_a_draft_is_created_edited_and_deleted_with_the_workers_permissions(self):
		frappe.set_user(self.email)
		shape = documentos.form("Note")
		self.assertIn("title", [f["fieldname"] for f in shape["fields"]])
		for field in shape["fields"]:
			self.assertNotIn(field["fieldname"], ("name", "owner", "docstatus"))
		made = documentos.save("Note", values={"title": "Nota del turno D1", "public": 1})
		note = frappe.get_doc("Note", made["name"])
		self.assertEqual(note.owner, self.email)
		documentos.save(
			"Note",
			name=note.name,
			values={"title": "Nota del turno D1 (corregida)"},
			modified=str(note.modified),
		)
		self.assertEqual(frappe.db.get_value("Note", note.name, "title"), "Nota del turno D1 (corregida)")
		# Someone else saved in between: the worker is told, nothing is overwritten.
		with self.assertRaises(frappe.TimestampMismatchError):
			documentos.save("Note", name=note.name, values={"title": "x"}, modified="2000-01-01 00:00:00")
		# Standard fields never come from the sheet.
		documentos.save("Note", name=note.name, values={"owner": "Administrator", "docstatus": 1})
		self.assertEqual(frappe.db.get_value("Note", note.name, "owner"), self.email)
		self.assertEqual(frappe.db.get_value("Note", note.name, "docstatus"), 0)
		with self.assertRaises(frappe.PermissionError):
			documentos.act("Note", note.name, "submit")  # not submittable
		self.assertTrue(documentos.act("Note", note.name, "delete")["deleted"])
		self.assertFalse(frappe.db.exists("Note", note.name))

	def test_a_resent_save_answers_the_draft_it_made_with_its_record(self):
		frappe.set_user(self.email)
		rid = frappe.generate_hash(length=12)
		title = f"Nota con id {rid}"
		first = documentos.save("Note", values={"title": title, "public": 1}, request_id=rid)
		self.assertEqual(first["registro"]["name"], first["name"])
		self.assertEqual(first["registro"]["doc"]["title"], title)
		frappe.db.after_commit.run()  # what the request's commit runs
		again = documentos.save("Note", values={"title": title, "public": 1}, request_id=rid)
		self.assertEqual(again["name"], first["name"])
		self.assertEqual(frappe.db.count("Note", {"title": title}), 1)
		# another id is another draft
		other = documentos.save("Note", values={"title": title, "public": 1}, request_id=f"{rid}-2")
		self.assertNotEqual(other["name"], first["name"])

	def test_a_resend_while_the_first_still_saves_is_told_to_wait(self):
		frappe.set_user(self.email)
		key = documentos._replay_key("save", frappe.generate_hash(length=12), "Note", None)
		self.assertIsNone(documentos._replayed(key))
		with self.assertRaises(frappe.TooManyRequestsError):
			documentos._replayed(key)
		frappe.db.after_rollback.run()  # a write rolled back answers nothing again
		self.assertIsNone(documentos._replayed(key))
		frappe.db.after_rollback.run()

	def test_a_resent_comment_is_written_once(self):
		frappe.set_user("Administrator")
		note = frappe.get_doc({"doctype": "Note", "title": "Nota con un comentario", "public": 1}).insert()
		frappe.set_user(self.email)
		rid = frappe.generate_hash(length=12)
		documentos.comment("Note", note.name, "Una sola vez", request_id=rid)
		frappe.db.after_commit.run()
		activity = documentos.comment("Note", note.name, "Una sola vez", request_id=rid)
		said = [e for e in activity["events"] if e["kind"] == "comment" and "Una sola vez" in e["text"]]
		self.assertEqual(len(said), 1)
		self.assertEqual(
			frappe.db.count(
				"Comment",
				{"reference_doctype": "Note", "reference_name": note.name, "comment_type": "Comment"},
			),
			1,
		)

	def test_typed_serials_go_on_a_draft_line_one_per_line(self):
		class Child:
			def has_field(self, fieldname):
				return fieldname in ("serial_no", "use_serial_batch_fields")

		row = frappe._dict(item_code="EQ-1", serial_no="", use_serial_batch_fields=0)
		documentos._set_serials(row, Child(), " 3510001 \n\n3510002 ")
		self.assertEqual((row.serial_no, row.use_serial_batch_fields), ("3510001\n3510002", 1))
		bundled = frappe._dict(item_code="EQ-1", serial_no="", serial_and_batch_bundle="SABB-1")
		documentos._set_serials(bundled, Child(), "")  # unchanged: nothing to refuse
		with self.assertRaises(frappe.ValidationError):
			documentos._set_serials(bundled, Child(), "3510003")

	def test_comment_and_assign_name_people_not_emails(self):
		frappe.set_user("Administrator")
		note = frappe.get_doc({"doctype": "Note", "title": "Nota para asignar D1", "public": 1}).insert()
		frappe.set_user(self.email)
		activity = documentos.comment("Note", note.name, "Revisar <b>hoy</b>")
		comment = next(e for e in activity["events"] if e["kind"] == "comment")
		self.assertEqual(comment["who"], "Lectora Documentos")
		self.assertIn("Revisar <b>hoy</b>", comment["text"])  # escaped, shown as typed
		with self.assertRaises(frappe.ValidationError):
			documentos.comment("Note", note.name, "   ")
		people = documentos.people("Lectora")
		self.assertIn(self.email, [p["user"] for p in people])
		for person in people:
			self.assertNotIn("@", person["name"])
		frappe.set_user("Administrator")
		activity = documentos.assign("Note", note.name, add=[self.email])
		self.assertIn(self.email, [a["user"] for a in activity["assigned"]])
		activity = documentos.assign("Note", note.name, remove=[self.email])
		self.assertNotIn(self.email, [a["user"] for a in activity["assigned"]])

	def test_tags_are_cleaned_kept_once_and_suggested(self):
		frappe.set_user("Administrator")
		note = frappe.get_doc({"doctype": "Note", "title": "Nota para etiquetar", "public": 1}).insert()
		activity = documentos.tag("Note", note.name, add=["Urgente", "urgente", "  Cliente,  VIP  "])
		self.assertEqual(activity["tags"], ["Urgente", "Cliente VIP"])
		self.assertTrue(activity["can"]["tag"])
		self.assertIn("Cliente VIP", documentos.tag_suggestions("Note", "vip"))
		activity = documentos.tag("Note", note.name, remove=["urgente"])
		self.assertEqual(activity["tags"], ["Cliente VIP"])

	def test_share_names_the_person_and_can_be_taken_back(self):
		frappe.set_user("Administrator")
		note = frappe.get_doc({"doctype": "Note", "title": "Nota para compartir", "public": 0}).insert()
		activity = documentos.share("Note", note.name, add=[self.email])
		shared = [s for s in activity["shared"] if s["user"] == self.email]
		self.assertEqual(shared[0]["name"], "Lectora Documentos")
		self.assertFalse(shared[0]["write"])
		self.assertTrue(frappe.has_permission("Note", "read", note.name, user=self.email))
		activity = documentos.share("Note", note.name, remove=[self.email])
		self.assertNotIn(self.email, [s["user"] for s in activity["shared"]])
		with self.assertRaises(frappe.ValidationError):
			documentos.share("Note", note.name, add=["nadie@example.com"])

	def test_only_allowlisted_mappers_run(self):
		frappe.set_user("Administrator")
		with self.assertRaises(frappe.PermissionError):
			documentos._maker("Quotation", "frappe.client.delete")
		with self.assertRaises(frappe.PermissionError):
			documentos._maker("Note", "sales_order")
		for (source, key), (path, target) in documentos.MAKERS.items():
			self.assertTrue(path.startswith("erpnext."), (source, key))
			self.assertTrue(target)

	def test_a_worker_saves_renames_and_deletes_their_own_list_views(self):
		from crm.api.views import get_views

		self._grant("Note")
		frappe.set_user(self.email)
		answer = documentos.save_view(
			"Note", "  Mis   notas ", {"q": "hoy", "f_public": "1", "evil": "x", "f_bad key": "y"}
		)
		self.assertFalse(answer["can_publish"])
		[view] = [v for v in answer["views"] if v["label"] == "Mis notas"]
		self.assertEqual(view["query"], {"q": "hoy", "f_public": "1"})
		self.assertTrue(view["mine"] and view["can_change"] and not view["public"])
		# The same name again updates that view instead of adding another.
		answer = documentos.save_view("Note", "Mis notas", {"q": "mañana"})
		mine = [v for v in answer["views"] if v["label"] == "Mis notas"]
		self.assertEqual([v["query"] for v in mine], [{"q": "mañana"}])
		# Only a manager saves for the whole team; the CRM's own pickers never list them.
		with self.assertRaises(frappe.PermissionError):
			documentos.save_view("Note", "Para todos", {"q": "x"}, public=1)
		with self.assertRaises(frappe.ValidationError):
			documentos.save_view("Note", "   ", {})
		self.assertNotIn(view["name"], [str(v.name) for v in get_views("Note")])
		# Someone else's private view is neither listed nor deletable.
		frappe.set_user("Administrator")
		self.assertNotIn(view["name"], [v["name"] for v in documentos.views("Note")["views"]])
		other = documentos.save_view("Note", "De la jefa", {"q": "x"})["views"]
		other_name = next(v["name"] for v in other if v["label"] == "De la jefa")
		frappe.set_user(self.email)
		with self.assertRaises(frappe.PermissionError):
			documentos.delete_view(other_name)
		answer = documentos.delete_view(view["name"])
		self.assertNotIn("Mis notas", [v["label"] for v in answer["views"]])
		with self.assertRaises(frappe.PermissionError):
			documentos.views("Email Account")


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestDocumentosERPNext(IntegrationTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		if "erpnext" not in frappe.get_installed_apps():
			self.skipTest("ERPNext is not installed")

	def test_documentos_module_turns_on_for_the_owner_with_curated_doctypes(self):
		answer = documentos.get_capabilities("documentos")
		self.assertTrue(answer["enabled"])
		self.assertIn("Sales Invoice", answer["capabilities"]["doctypes"])
		self.assertTrue(documentos.get_capabilities("inventario")["enabled"])

	def test_boot_reports_both_modules(self):
		from crm.api import shell

		modules = shell.boot(fresh=1)["modules"]
		self.assertTrue(modules["documentos"]["enabled"])
		self.assertIn("Quotation", modules["documentos"]["capabilities"]["doctypes"])
		self.assertTrue(modules["inventario"]["enabled"])

	def test_customer_record_lists_its_connections_by_group(self):
		customer = frappe.get_doc(
			{
				"doctype": "Customer",
				"customer_name": "Cliente Conexiones D1",
				"customer_type": "Individual",
			}
		).insert(ignore_permissions=True)
		bundle = documentos.record("Customer", customer.name)
		doctypes = {item["doctype"] for group in bundle["connections"] for item in group["items"]}
		self.assertIn("Sales Invoice", doctypes)
		for group in bundle["connections"]:
			for item in group["items"]:
				self.assertTrue(item["filters"])
		self.assertTrue(bundle["actions"]["duplicate"]["allowed"] in (True, False))
		self.assertFalse(bundle["actions"]["submit"]["allowed"])  # not submittable

	def test_a_dashboard_naming_a_missing_doctype_still_opens_the_record(self):
		# ERPNext 16.52 lists «Item Standard Cost» on Item without shipping it.
		from frappe.model.meta import Meta

		customer = frappe.get_doc(
			{
				"doctype": "Customer",
				"customer_name": "Cliente Conexiones Fantasma",
				"customer_type": "Individual",
			}
		).insert(ignore_permissions=True)
		real = Meta.get_dashboard_data

		def with_ghost(meta):
			data = real(meta)
			data.transactions = [
				*data.transactions,
				{"label": "Fantasma", "items": ["Doctype Que No Existe"]},
			]
			return data

		with patch.object(Meta, "get_dashboard_data", with_ghost):
			bundle = documentos.record("Customer", customer.name)
		doctypes = {item["doctype"] for group in bundle["connections"] for item in group["items"]}
		self.assertIn("Sales Invoice", doctypes)
		self.assertNotIn("Doctype Que No Existe", doctypes)
		self.assertNotIn("Fantasma", [group["label"] for group in bundle["connections"]])

	def test_a_record_carries_how_to_reach_its_person(self):
		customer = frappe.get_doc(
			{
				"doctype": "Customer",
				"customer_name": "Cliente Alcance D4",
				"customer_type": "Individual",
			}
		).insert(ignore_permissions=True)
		customer.db_set({"mobile_no": "+52 667 100 2000", "email_id": "alcance@example.com"})
		self.assertEqual(
			documentos.record("Customer", customer.name)["header"]["reach"],
			{"phone": "+52 667 100 2000", "email": "alcance@example.com"},
		)
		quote = frappe.new_doc("Quotation")
		quote.update(
			{"quotation_to": "Customer", "party_name": customer.name, "contact_email": "compras@example.com"}
		)
		party = {"doctype": "Customer", "name": customer.name}
		self.assertEqual(
			documentos._reach(quote, party),
			{"phone": "+52 667 100 2000", "email": "compras@example.com"},
		)

	def test_hub_counts_only_readable_lists(self):
		out = documentos.hub("documentos")
		self.assertIn("Sales Invoice", out)
		self.assertIn("attention", out["Sales Invoice"])
		self.assertGreaterEqual(out["Sales Invoice"]["drafts"], 0)

	def test_palette_search_needs_two_characters(self):
		self.assertEqual(documentos.search("a"), [])
		self.assertIsInstance(documentos.search("Cliente"), list)

	def test_sales_invoice_form_draft_and_print_formats(self):
		shape = documentos.form("Sales Invoice", fields=["customer", "due_date", "debit_to"])
		self.assertEqual([f["fieldname"] for f in shape["fields"]][:2], ["customer", "due_date"])
		self.assertEqual(shape["fields"][0]["options"], "Customer")
		self.assertEqual(shape["items"]["fieldname"], "items")
		self.assertIn("qty", shape["items"]["fields"])
		blank = documentos.draft("Sales Invoice")
		self.assertEqual(blank["doc"]["doctype"], "Sales Invoice")
		self.assertEqual(blank["doc"]["docstatus"], 0)
		formats = documentos.print_formats("Sales Invoice")
		self.assertEqual(formats[-1]["name"], "Standard")
		self.assertEqual(sum(1 for f in formats if f["default"]) >= 1, True)

	def test_every_mapper_on_the_allowlist_is_whitelisted_in_erpnext(self):
		for path, _target in documentos.MAKERS.values():
			fn = frappe.get_attr(path)
			self.assertIn(fn, frappe.whitelisted, path)

	def test_rows_carry_an_items_summary_when_asked(self):
		page = documentos.rows("Sales Invoice", limit=5, fields=["_items", "customer"])
		for row in page["rows"]:
			self.assertIn("items", row)
			self.assertLessEqual(len(row["items"]["first"]), documentos.ITEMS_IN_ROW)
			self.assertGreaterEqual(row["items"]["count"], len(row["items"]["first"]))
		plain = documentos.rows("Sales Invoice", limit=2)
		for row in plain["rows"]:
			self.assertNotIn("items", row)

	def test_rows_filter_on_a_child_table(self):
		# «Vendedor» filters on the Sales Team child table (D2 profiles).
		page = documentos.rows(
			"Sales Order", filters=[["Sales Team", "sales_person", "=", "No existe D2"]], limit=2
		)
		self.assertEqual(page["rows"], [])


def _field(fieldname, label, fieldtype="Data", permlevel=0, hidden=0, read_only=0, options=None):
	return SimpleNamespace(
		fieldname=fieldname,
		label=label,
		fieldtype=fieldtype,
		permlevel=permlevel,
		hidden=hidden,
		read_only=read_only,
		options=options,
	)


class _FakeDoc:
	"""The parts of a Document that Actividad's diff reads."""

	def __init__(self, fields, masked=(), read_permlevels=(0,), rows=None):
		self.doctype = "Fake Doc"
		self.meta = SimpleNamespace(
			fields=list(fields),
			get_field=lambda name: next((f for f in fields if f.fieldname == name), None),
			get_permlevel_access=lambda permission_type="read": list(read_permlevels),
			get_masked_fields=lambda parenttype=None: list(masked),
		)
		self._rows = rows or {}

	def get(self, name, default=None):
		return self._rows.get(name, default)


class _FakeChildMeta:
	def __init__(self, fields, masked=()):
		self._fields = list(fields)
		self._masked = list(masked)

	def has_field(self, name):
		return any(f.fieldname == name for f in self._fields)

	def get_field(self, name):
		return next((f for f in self._fields if f.fieldname == name), None)

	def get_masked_fields(self, parenttype=None):
		return list(self._masked)


def _event(doc, data):
	row = frappe._dict(data=json.dumps(data))
	return documentos._version_event(doc, row)


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestDocumentosActividadDiff(TestCase):
	def test_money_field_reads_as_old_and_new_numbers(self):
		doc = _FakeDoc([_field("grand_total", "Grand Total", fieldtype="Currency")])
		event = _event(doc, {"changed": [["grand_total", "$ 2,000.00", 2500.0]]})
		self.assertEqual(event["kind"], "edit")
		self.assertEqual(
			event["changes"],
			[{"label": "Grand Total", "type": "money", "from": 2000.0, "to": 2500.0}],
		)

	def test_submit_and_cancel_stay_submit_and_cancel(self):
		doc = _FakeDoc([_field("status", "Status", fieldtype="Select")])
		self.assertEqual(_event(doc, {"changed": [["docstatus", 0, 1]]})["kind"], "submit")
		self.assertEqual(_event(doc, {"changed": [["docstatus", 1, 2]]})["kind"], "cancel")

	def test_hidden_permlevel_and_masked_fields_never_show_their_values(self):
		public = _field("remarks", "Remarks")
		hidden = _field("internal_note", "Internal Note", hidden=1)
		private = _field("salary", "Salary", permlevel=1)
		masked = _field("phone", "Phone")
		doc = _FakeDoc([public, hidden, private, masked], masked=[masked])
		event = _event(
			doc,
			{
				"changed": [
					["remarks", "Antes", "Después"],
					["internal_note", "secreto oculto", "otro secreto"],
					["salary", 1000, 2000],
					["phone", "555-1000", "555-2000"],
				]
			},
		)
		self.assertEqual([change["label"] for change in event["changes"]], ["Remarks"])
		shown = json.dumps(event, ensure_ascii=False)
		for leaked in ("secreto", "1000", "2000", "555-1000", "555-2000", "Salary", "Phone"):
			self.assertNotIn(leaked, shown)

	def test_a_permlevel_the_worker_can_read_does_show(self):
		private = _field("salary", "Salary", fieldtype="Int", permlevel=1)
		doc = _FakeDoc([private], read_permlevels=(0, 1))
		event = _event(doc, {"changed": [["salary", 1000, 2000]]})
		self.assertEqual(event["changes"][0]["from"], 1000.0)
		self.assertEqual(event["changes"][0]["to"], 2000.0)

	def test_bookkeeping_only_edit_is_no_event(self):
		# Every save re-stamps the posting time and re-saves inherited columns.
		doc = _FakeDoc([_field("posting_time", "Posting Time", fieldtype="Time")])
		self.assertIsNone(_event(doc, {"changed": [["posting_time", "10:00:00", "10:00:01"]]}))

	def test_a_field_reset_to_null_over_zero_is_no_change(self):
		# ERPNext re-saves «Purchase Expense Claimed» as 0.0 → null on every edit of a bill.
		claimed = _field("base_claimed", "Purchase Expense Claimed", fieldtype="Currency")
		remarks = _field("remarks", "Remarks", fieldtype="Small Text")
		doc = _FakeDoc([claimed, remarks])
		self.assertIsNone(_event(doc, {"changed": [["base_claimed", 0.0, None]]}))
		event = _event(
			doc, {"changed": [["base_claimed", 0.0, None], ["remarks", "revisión 1", "revisión 2"]]}
		)
		self.assertEqual(event["fields"], ["Remarks"])
		self.assertEqual([c["label"] for c in event["changes"]], ["Remarks"])

	def test_reset_to_default_child_columns_are_not_a_row_change(self):
		for old, new, noise in (
			("", None, True),
			(0, None, True),
			(0.0, None, True),
			(None, None, True),
			("IVA 16%", None, False),
			(1, 2, False),
		):
			with self.subTest(old=old, new=new):
				self.assertEqual(documentos._reset_noise(old, new), noise)

	def test_item_rows_read_which_item_and_how_much(self):
		table = _field("items", "Items", fieldtype="Table", options="Fake Item")
		quantity = _field("qty", "Quantity", fieldtype="Float")
		amount = _field("amount", "Amount", fieldtype="Currency")
		child = _FakeChildMeta(
			[
				_field("item_code", "Item Code"),
				_field("item_name", "Item Name"),
				quantity,
				amount,
				# Derived columns a save writes from qty/amount: not the worker's change.
				_field("stock_qty", "Quantity in Stock UOM", fieldtype="Float"),
				_field("base_amount", "Amount (Company Currency)", fieldtype="Currency"),
				_field("tax_code", "Tax Code"),
			],
		)
		row = frappe._dict(name="row-1", item_name="Funda iPhone", qty=2, amount=250.0)
		doc = _FakeDoc([table], rows={"items": [row]})
		data = {
			"added": [["items", {"item_name": "Funda iPhone", "qty": 1, "amount": 250.0}]],
			"removed": [["items", {"item_name": "Mica templada", "qty": 2, "amount": 100.0}]],
			"row_changed": [
				[
					"items",
					0,
					"row-1",
					[
						["tax_code", "", None],
						["qty", 1, 2],
						["stock_qty", 1, 2],
						["amount", "$ 250.00", "$ 500.00"],
						["base_amount", "$ 250.00", "$ 500.00"],
					],
				]
			],
		}
		with patch("crm.api.documentos.frappe.get_meta", return_value=child):
			event = _event(doc, data)
		# One added, one removed and one meaningful changed row: the tax_code reset is noise.
		self.assertEqual(event["rows"], 3)
		self.assertEqual(event["tables"], [{"label": "Items", "count": 3}])
		self.assertEqual(
			event["items"]["added"],
			[{"label": "Funda iPhone", "qty": 1.0, "amount": 250.0}],
		)
		self.assertEqual(
			event["items"]["removed"],
			[{"label": "Mica templada", "qty": 2.0, "amount": 100.0}],
		)
		self.assertEqual(
			event["items"]["changed"],
			[
				{
					"label": "Funda iPhone",
					"changes": [
						{"label": "Quantity", "type": "number", "from": 1.0, "to": 2.0},
						{"label": "Amount", "type": "money", "from": 250.0, "to": 500.0},
					],
				}
			],
		)

	def test_a_contacts_rows_read_by_their_address_phone_or_linked_record(self):
		"""Contacto's Actividad (E3): a contact has no items; its email, phone and link rows name themselves, and a toggled «principal» reads under the phone it belongs to."""
		emails = _field("email_ids", "Email IDs", fieldtype="Table", options="Contact Email")
		phones = _field("phone_nos", "Contact Numbers", fieldtype="Table", options="Contact Phone")
		links = _field("links", "Links", fieldtype="Table", options="Dynamic Link")
		children = {
			"Contact Email": _FakeChildMeta(
				[_field("email_id", "Email ID"), _field("is_primary", "Is Primary", fieldtype="Check")]
			),
			"Contact Phone": _FakeChildMeta(
				[
					_field("phone", "Number"),
					_field("is_primary_mobile_no", "Is Primary Mobile", fieldtype="Check"),
				]
			),
			"Dynamic Link": _FakeChildMeta(
				[
					_field("link_doctype", "Link Document Type"),
					_field("link_name", "Link Name"),
					_field("link_title", "Link Title"),
				]
			),
		}
		phone_row = frappe._dict(name="ph-1", phone="55 1234 5678")
		doc = _FakeDoc([emails, phones, links], rows={"phone_nos": [phone_row]})
		data = {
			"added": [
				["email_ids", {"email_id": "ana@x.mx", "is_primary": 1}],
				[
					"links",
					{"link_doctype": "Customer", "link_name": "CUST-1", "link_title": "Cliente prueba"},
				],
			],
			"removed": [["email_ids", {"email_id": "vieja@x.mx"}]],
			"row_changed": [["phone_nos", 0, "ph-1", [["is_primary_mobile_no", 0, 1]]]],
		}
		with patch("crm.api.documentos.frappe.get_meta", side_effect=lambda name: children[name]):
			event = _event(doc, data)
		self.assertEqual([row["label"] for row in event["items"]["added"]], ["ana@x.mx", "Cliente prueba"])
		self.assertEqual([row["label"] for row in event["items"]["removed"]], ["vieja@x.mx"])
		self.assertEqual(event["items"]["changed"][0]["label"], "55 1234 5678")
		self.assertEqual(event["items"]["changed"][0]["changes"][0]["label"], "Is Primary Mobile")
		self.assertEqual(event["rows"], 4)

	def test_a_row_without_a_name_only_counts(self):
		schedule = _field(
			"payment_schedule", "Payment Schedule", fieldtype="Table", options="Payment Schedule"
		)
		child = _FakeChildMeta(
			[
				_field("due_date", "Due Date", fieldtype="Date"),
				_field("payment_amount", "Payment Amount", fieldtype="Currency"),
			]
		)
		doc = _FakeDoc([schedule], rows={"payment_schedule": []})
		data = {"added": [["payment_schedule", {"due_date": "2026-11-01", "payment_amount": 100}]]}
		with patch("crm.api.documentos.frappe.get_meta", return_value=child):
			event = _event(doc, data)
		self.assertEqual((event["rows"], event.get("items")), (1, None))

	def test_a_row_with_only_noise_leaves_no_item_detail(self):
		table = _field("items", "Items", fieldtype="Table", options="Fake Item")
		child = _FakeChildMeta([_field("item_code", "Item Code"), _field("tax_code", "Tax Code")])
		doc = _FakeDoc([table], rows={"items": []})
		data = {"row_changed": [["items", 0, "row-9", [["tax_code", "", None]]]]}
		with patch("crm.api.documentos.frappe.get_meta", return_value=child):
			self.assertIsNone(_event(doc, data))

	def test_the_same_amount_under_two_labels_reads_once(self):
		total = _field("total", "Total", fieldtype="Currency")
		grand_total = _field("grand_total", "Grand Total", fieldtype="Currency")
		doc = _FakeDoc([total, grand_total])
		event = _event(
			doc,
			{"changed": [["total", "$ 100.00", 120.0], ["grand_total", "$ 100.00", 120.0]]},
		)
		# «Grand Total» is the label the record reads; the twin «Total» would repeat it.
		self.assertEqual(
			event["changes"],
			[{"label": "Grand Total", "type": "money", "from": 100.0, "to": 120.0}],
		)

	def test_a_select_reads_its_translated_option_and_a_check_reads_si(self):
		doc = _FakeDoc(
			[
				_field("status", "Status", fieldtype="Select", options="Draft\nPaid"),
				_field("is_return", "Is Return", fieldtype="Check"),
			]
		)
		event = _event(
			doc,
			{
				"changed": [
					["status", "Draft", "Paid"],
					["is_return", 0, 1],
				]
			},
		)
		by_label = {change["label"]: change for change in event["changes"]}
		self.assertEqual(by_label["Status"]["from"], frappe._("Draft"))
		self.assertEqual(by_label["Status"]["to"], frappe._("Paid"))
		self.assertEqual(by_label["Is Return"]["from"], frappe._("No"))
		self.assertEqual(by_label["Is Return"]["to"], frappe._("Yes"))

	def test_long_text_is_stripped_and_cut_for_the_phone(self):
		doc = _FakeDoc([_field("remarks", "Remarks", fieldtype="Text")])
		long_html = "<p>" + ("palabra " * 60) + "</p>"
		event = _event(doc, {"changed": [["remarks", None, long_html]]})
		value = event["changes"][0]["to"]
		self.assertNotIn("<p>", value)
		self.assertLessEqual(len(value), documentos.MAX_DIFF_TEXT)

	def test_many_changed_fields_stay_capped(self):
		fields = [_field(f"field_{i}", f"Field {i}") for i in range(10)]
		doc = _FakeDoc(fields)
		event = _event(doc, {"changed": [[f.fieldname, "a", "b"] for f in fields]})
		self.assertEqual(len(event["changes"]), documentos.MAX_DIFF_FIELDS)
		self.assertEqual(event["changes_more"], 10 - documentos.MAX_DIFF_FIELDS)


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestDocumentosActividadEndToEnd(IntegrationTestCase):
	def test_a_stored_version_shows_its_field_diff_in_actividad(self):
		# Frappe writes this row on a save that tracks changes; the site's Note may not
		# track them, so the stored row is what this test needs (Actividad reads Versions).
		frappe.set_user("Administrator")
		note = frappe.get_doc({"doctype": "Note", "title": "Nota del turno", "public": 1}).insert()
		frappe.get_doc(
			{
				"doctype": "Version",
				"ref_doctype": "Note",
				"docname": note.name,
				"data": json.dumps(
					{
						"added": [],
						"changed": [
							[
								"content",
								"<p>Llamar al proveedor</p>",
								"<p>Llamar al proveedor el lunes</p>",
							]
						],
						"removed": [],
						"row_changed": [],
					}
				),
			}
		).insert(ignore_permissions=True)
		events = documentos.timeline("Note", note.name)["events"]
		edit = next(event for event in events if event["kind"] == "edit")
		label = frappe._(frappe.get_meta("Note").get_field("content").label)
		change = next(change for change in edit["changes"] if change["label"] == label)
		self.assertEqual(change["type"], "text")
		self.assertEqual(change["from"], "Llamar al proveedor")
		self.assertEqual(change["to"], "Llamar al proveedor el lunes")
		self.assertNotIn("@", edit["who"])


def _employee(fields, read_permlevels=(0,)):
	doc = _FakeDoc(fields, read_permlevels=read_permlevels)
	doc.doctype = "Employee"
	return doc


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestDocumentosActividadPersona(TestCase):
	"""A person's record (Equipo) reads as the owner's steps: never a field label, an arrow, a login or an ID (muelle-ui: activity lines name the step)."""

	USER = _field("user_id", "User ID", fieldtype="Link", options="User")
	PERMISSION = _field("create_user_permission", "Create User Permission", fieldtype="Check")

	def test_access_given_is_one_step_without_the_login(self):
		doc = _employee([self.USER, self.PERMISSION])
		event = _event(
			doc,
			{"changed": [["user_id", None, "lucia.herrera@example.com"], ["create_user_permission", 0, 1]]},
		)
		self.assertEqual(event, {"kind": "edit", "steps": ["gave them access"]})
		self.assertNotIn("@", json.dumps(event))
		removed = _event(doc, {"changed": [["user_id", "lucia.herrera@example.com", None]]})
		self.assertEqual(removed["steps"], ["removed their access"])

	def test_bookkeeping_alone_makes_no_event(self):
		doc = _employee([self.USER, self.PERMISSION])
		self.assertIsNone(_event(doc, {"changed": [["create_user_permission", 1, 0]]}))

	def test_job_title_and_status_read_as_the_owners_steps(self):
		doc = _employee(
			[
				_field("designation", "Designation", fieldtype="Link", options="Designation"),
				_field("status", "Status", fieldtype="Select"),
			]
		)
		event = _event(doc, {"changed": [["designation", "", "Vendedor"], ["status", "Active", "Left"]]})
		self.assertEqual(event["steps"], ["changed their job title to Vendedor", "recorded that they left"])
		self.assertNotIn("changes", event)

	def test_who_they_report_to_is_a_name_never_an_id(self):
		doc = _employee([_field("reports_to", "Reports to", fieldtype="Link", options="Employee")])
		with patch("crm.api.documentos_pasos.frappe.db.get_value", return_value="Karla Méndez"):
			event = _event(doc, {"changed": [["reports_to", None, "HR-EMP-00003"]]})
		self.assertEqual(event["steps"], ["changed who they report to: Karla Méndez"])
		self.assertNotIn("HR-EMP", json.dumps(event))

	def test_other_fields_fold_into_one_step_and_unreadable_ones_make_none(self):
		doc = _employee(
			[
				_field("gender", "Gender", fieldtype="Link", options="Gender"),
				_field("marital_status", "Marital Status", fieldtype="Select"),
				_field("ctc", "Cost to Company", fieldtype="Currency", permlevel=1),
			]
		)
		event = _event(doc, {"changed": [["gender", "", "Female"], ["marital_status", "", "Single"]]})
		self.assertEqual(event["steps"], ["updated their details"])
		self.assertIsNone(_event(doc, {"changed": [["ctc", 1000, 2000]]}))

	def test_a_user_link_in_the_ledger_names_the_person(self):
		doc = _FakeDoc([_field("approver", "Approver", fieldtype="Link", options="User")])
		with patch("crm.api.documentos.get_fullname", return_value="Lucía Herrera Soto"):
			event = _event(doc, {"changed": [["approver", None, "lucia.herrera@example.com"]]})
		self.assertEqual(
			event["changes"],
			[{"label": "Approver", "type": "text", "from": "", "to": "Lucía Herrera Soto"}],
		)
		self.assertNotIn("@", json.dumps(event))


@skipIf(not HAS_FRAPPE, "Frappe is not installed")
class TestConfirmedBy(TestCase):
	def test_the_save_that_moved_docstatus_to_one_names_who_confirmed(self):
		versions = [
			{
				"owner": "ana@x.mx",
				"creation": "2026-10-01 10:00",
				"data": json.dumps({"changed": [["qty", 1, 2]]}),
			},
			{
				"owner": "marco@x.mx",
				"creation": "2026-10-02 09:00",
				"data": json.dumps({"changed": [["docstatus", 0, 1], ["status", "Draft", "To Bill"]]}),
			},
		]
		self.assertEqual(documentos_compras.confirmed_by(versions), ("marco@x.mx", "2026-10-02 09:00"))

	def test_an_untitled_requisicion_reads_by_its_items(self):
		from unittest.mock import patch

		rows = [
			frappe._dict(parent="MR-1", item_name="Pantalla Redmi 13C", item_code="A", idx=1),
			frappe._dict(parent="MR-1", item_name="Pantalla iPhone 13", item_code="B", idx=2),
			frappe._dict(parent="MR-1", item_name="", item_code="C", idx=3),
			frappe._dict(parent="MR-2", item_name="", item_code="FUNDA-1", idx=1),
		]
		with patch.object(documentos_compras.frappe, "get_all", return_value=rows):
			titles = documentos_compras._items_titles("Material Request", ["MR-1", "MR-2"])
		self.assertEqual(titles, {"MR-1": "Pantalla Redmi 13C y 2 más", "MR-2": "FUNDA-1"})
		self.assertEqual(documentos_compras._items_titles("Purchase Order", ["PO-1"]), {})

	def test_no_confirmation_logged(self):
		self.assertEqual(documentos_compras.confirmed_by([{"data": "not json"}]), (None, None))
		self.assertEqual(documentos_compras.confirmed_by([]), (None, None))

	def test_stages_run_from_requisicion_to_pago(self):
		self.assertEqual(
			[key for key, _label, _doctypes in documentos_compras.STAGES],
			["requisicion", "cotizacion", "orden", "recepcion", "factura", "pago"],
		)
		self.assertEqual(documentos_compras.STAGE_OF["Purchase Receipt"], "recepcion")

	def test_purchase_mappers_are_on_the_allowlist(self):
		for key in [
			("Material Request", "purchase_order"),
			("Material Request", "supplier_quotation"),
			("Request for Quotation", "supplier_quotation"),
			("Supplier Quotation", "purchase_order"),
			("Purchase Order", "purchase_receipt"),
			("Purchase Receipt", "purchase_invoice"),
			("Purchase Invoice", "payment"),
		]:
			self.assertIn(key, documentos.MAKERS)


NAMES = {
	"ernesto@x.mx": "Ernesto Encargado",
	"marco@x.mx": "Marco Dueño",
	"contabot@x.mx": "Contabot",
}


def _version(owner, when, data):
	return frappe._dict(owner=owner, creation=when, data=json.dumps(data, separators=(",", ":")))


def _store(rows):
	"""frappe.get_all over a fixture of Version rows: honours the `data like` filter, the order and the limit, so the read is exercised the way the database answers it."""

	def get_all(doctype, filters=None, fields=None, order_by="", limit=None, **_kw):
		assert doctype == "Version"
		out = list(rows)
		like = (filters or {}).get("data")
		if like:
			needle = like[1].strip("%")
			out = [r for r in out if needle in r.data]
		out.sort(key=lambda r: r.creation, reverse="desc" in order_by)
		return out[:limit] if limit else out

	return get_all


@skipIf(not HAS_FRAPPE, "Frappe is not installed")
class TestWho(TestCase):
	"""`_who` with a fixture of Versions and captures: no site."""

	def setUp(self):
		from unittest.mock import patch

		for p in (
			patch.object(documentos, "_person", side_effect=lambda u: NAMES.get(u, u)),
			patch.object(documentos_compras, "_person", side_effect=lambda u: NAMES.get(u, u)),
			patch.object(frappe, "get_installed_apps", return_value=["frappe", "erpnext", "crm", "doco"]),
		):
			p.start()
			self.addCleanup(p.stop)

	def doc(self, owner, docstatus=1):
		"""A chain row as `cadena` reads it (`get_list`): no `doctype` attribute on it."""
		return frappe._dict(name="ACC-PINV-1", owner=owner, creation="2026-10-01 10:00", docstatus=docstatus)

	def with_capture(self, requested_by, agent="contabot@x.mx"):
		"""doco's side: the agent user, and the capture that created the record."""
		import sys
		import types
		from unittest.mock import patch

		actors = types.ModuleType("doco.docoutils.books.actors")
		actors.is_agent = lambda user: user == agent
		for p in (
			patch.dict(sys.modules, {"doco.docoutils.books.actors": actors}),
			patch.object(frappe.db, "get_value", return_value=requested_by),
		):
			p.start()
			self.addCleanup(p.stop)

	def test_a_draft_edited_forty_times_then_submitted_names_its_submitter(self):
		from unittest.mock import patch

		rows = [
			# Edits that add item rows carry a child «docstatus» too: the filter cannot tell
			# them from the submit; only the order and the content do.
			_version(
				"ernesto@x.mx",
				f"2026-10-01 10:{i:02d}",
				{"added": [["items", {"item_code": f"A{i}", "docstatus": 0}]]}
				if i % 4 == 0
				else {"changed": [["remarks", f"v{i}", f"v{i + 1}"]]},
			)
			for i in range(1, 41)
		]
		rows.append(
			_version(
				"marco@x.mx",
				"2026-10-02 09:00",
				{"changed": [["docstatus", 0, 1], ["status", "Draft", "Unpaid"]]},
			)
		)
		rows.append(_version("ernesto@x.mx", "2026-10-02 09:30", {"changed": [["remarks", "x", "y"]]}))
		self.with_capture(None)
		with patch.object(frappe, "get_all", side_effect=_store(rows)):
			people = documentos_compras._who("Purchase Invoice", self.doc("ernesto@x.mx"))
		self.assertEqual(
			people,
			[
				{"verb": "Capturó", "name": "Ernesto Encargado", "when": "2026-10-01 10:00"},
				{"verb": "Registró", "name": "Marco Dueño", "when": "2026-10-02 09:00"},
			],
		)

	def test_a_record_the_bot_built_for_a_person_names_the_person_with_the_bot(self):
		self.with_capture("ernesto@x.mx")
		people = documentos_compras._who("Purchase Invoice", self.doc("contabot@x.mx", docstatus=0))
		self.assertEqual(
			people,
			[{"verb": "Capturó", "name": "Ernesto Encargado", "when": "2026-10-01 10:00", "via": "Contabot"}],
		)

	def test_a_bot_record_nobody_asked_for_stays_the_bots(self):
		self.with_capture(None)
		people = documentos_compras._who("Purchase Invoice", self.doc("contabot@x.mx", docstatus=0))
		self.assertEqual(people, [{"verb": "Capturó", "name": "Contabot", "when": "2026-10-01 10:00"}])

	def test_a_persons_own_record_never_asks_for_a_capture(self):
		from unittest.mock import patch

		self.with_capture("marco@x.mx")
		with patch.object(frappe.db, "get_value", side_effect=AssertionError("asked for a capture")):
			people = documentos_compras._who("Purchase Invoice", self.doc("ernesto@x.mx", docstatus=0))
		self.assertEqual(
			people, [{"verb": "Capturó", "name": "Ernesto Encargado", "when": "2026-10-01 10:00"}]
		)

	def test_a_doco_without_the_helper_leaves_the_record_to_its_owner(self):
		import sys
		from unittest.mock import patch

		# None in sys.modules makes the import raise ImportError (an older doco image).
		with patch.dict(sys.modules, {"doco.docoutils.books.actors": None}):
			self.assertEqual(
				documentos._made_by("Purchase Invoice", self.doc("contabot@x.mx")), ("Contabot", None)
			)

	def test_actividad_create_event_carries_the_same_attribution(self):
		self.with_capture("ernesto@x.mx")
		self.assertEqual(
			documentos._made_by("Purchase Invoice", self.doc("contabot@x.mx")),
			("Ernesto Encargado", "Contabot"),
		)
		self.with_capture(None)
		self.assertEqual(
			documentos._made_by("Purchase Invoice", self.doc("ernesto@x.mx")), ("Ernesto Encargado", None)
		)


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestCadenaERPNext(IntegrationTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		if "erpnext" not in frappe.get_installed_apps():
			self.skipTest("ERPNext is not installed")

	def tearDown(self):
		frappe.set_user("Administrator")

	def _confirmed(self, doctype):
		"""A confirmed Purchase Order or Material Request: one of this site, or one made here."""
		if name := frappe.db.get_value(doctype, {"docstatus": 1}, "name"):
			return name
		company = frappe.db.get_single_value("Global Defaults", "default_company") or frappe.db.get_value(
			"Company", {}, "name"
		)
		tag, later = frappe.generate_hash(length=6), add_days(nowdate(), 3)
		item = frappe.get_doc(
			{
				"doctype": "Item",
				"item_code": f"CADENA-{tag}",
				"item_group": frappe.db.get_value("Item Group", {"is_group": 0}, "name"),
				"stock_uom": "Nos",
				"is_stock_item": 0,
			}
		).insert(ignore_permissions=True)
		doc = frappe.get_doc({"doctype": doctype, "company": company, "schedule_date": later})
		if doctype == "Purchase Order":
			supplier = {
				"doctype": "Supplier",
				"supplier_name": f"Proveedor {tag}",
				"supplier_type": "Company",
			}
			doc.supplier = frappe.get_doc(supplier).insert(ignore_permissions=True).name
		else:
			doc.material_request_type = "Purchase"
		doc.append(
			"items",
			{
				"item_code": item.name,
				"qty": 1,
				"rate": 10,
				"schedule_date": later,
				"warehouse": frappe.db.get_value("Warehouse", {"company": company, "is_group": 0}, "name"),
			},
		)
		doc.insert(ignore_permissions=True).submit()
		return doc.name

	def test_every_chain_link_is_a_real_field(self):
		for child, parent, field, target in documentos_compras.EDGES:
			meta = frappe.get_meta(child)
			self.assertTrue(meta.istable, child)
			df = meta.get_field(field)
			self.assertIsNotNone(df, f"{child}.{field}")
			self.assertEqual(df.options, target, f"{child}.{field}")
			self.assertTrue(
				any(t.options == child for t in frappe.get_meta(parent).get_table_fields()), (parent, child)
			)

	def test_a_doctype_outside_the_chain_has_no_chain(self):
		self.assertEqual(documentos_compras.chain("Sales Invoice", "X")["stages"], [])

	def test_a_guest_cannot_read_a_chain(self):
		name = self._confirmed("Purchase Order")
		frappe.set_user("Guest")
		with self.assertRaises(frappe.PermissionError):
			documentos_compras.cadena("Purchase Order", name)

	def test_an_order_stands_in_its_own_stage(self):
		name = self._confirmed("Purchase Order")
		answer = documentos_compras.cadena("Purchase Order", name)
		orden = next(s for s in answer["stages"] if s["key"] == "orden")
		here = [d for d in orden["docs"] if d["here"]]
		self.assertEqual([d["name"] for d in here], [name])
		for stage in answer["stages"]:
			for doc in stage["docs"]:
				for person in doc["people"]:
					self.assertNotIn("@", person["name"])

	def test_a_mapper_step_needs_create_on_its_target(self):
		name = self._confirmed("Material Request")
		actions = documentos._actions(frappe.get_doc("Material Request", name))
		self.assertTrue(actions["make_purchase_order"]["allowed"])
		self.assertIn("make_supplier_quotation", actions)
		draft = frappe.db.get_value("Material Request", {"docstatus": 0}, "name")
		if draft:
			self.assertNotIn(
				"make_purchase_order", documentos._actions(frappe.get_doc("Material Request", draft))
			)

	def test_an_order_from_an_old_requisicion_is_required_by_today_or_later(self):
		from frappe.utils import getdate, nowdate

		po = frappe.new_doc("Purchase Order")
		po.append("items", {"item_code": "X", "schedule_date": "2020-01-10"})
		po.append("items", {"item_code": "Y", "schedule_date": "2999-01-10"})
		documentos._header_dates(po)
		self.assertEqual(getdate(po.schedule_date), getdate(nowdate()))
		self.assertEqual(getdate(po.items[0].schedule_date), getdate(nowdate()))
		self.assertEqual(getdate(po.items[1].schedule_date), getdate("2999-01-10"))

	def test_rows_without_dates_take_the_requisicion_date(self):
		from frappe.utils import add_days, getdate, nowdate

		later = add_days(nowdate(), 5)
		po = frappe.new_doc("Purchase Order")
		po.append("items", {"item_code": "X"})
		po.append("items", {"item_code": "Y"})
		documentos._header_dates(po, later)
		self.assertEqual([getdate(r.schedule_date) for r in po.items], [getdate(later)] * 2)
		self.assertEqual(getdate(po.schedule_date), getdate(later))
		old = frappe.new_doc("Purchase Order")
		old.append("items", {"item_code": "X"})
		documentos._header_dates(old, "2020-01-01")
		self.assertEqual(getdate(old.schedule_date), getdate(nowdate()))

	def test_paying_a_supplier_is_for_accounts_managers(self):
		self.assertTrue(documentos._may_make("Purchase Invoice", "payment", "Payment Entry"))  # Administrator
		frappe.set_user("Guest")
		self.assertFalse(documentos._may_make("Purchase Invoice", "payment", "Payment Entry"))

	def test_hidden_counts_live_documents_the_caller_cannot_read(self):
		name = self._confirmed("Purchase Order")
		self.assertEqual(documentos_compras._hidden("Purchase Order", {name}, set()), 1)
		self.assertEqual(documentos_compras._hidden("Purchase Order", {name}, {name}), 0)
		self.assertEqual(documentos_compras._hidden("Purchase Order", {"NO-EXISTE"}, set()), 0)
		answer = documentos_compras.cadena("Purchase Order", name)  # Administrator reads everything
		self.assertTrue(all(stage["hidden"] == 0 for stage in answer["stages"]))

	def test_a_mapped_order_starts_from_the_last_purchase_rate(self):
		from unittest.mock import patch

		po = frappe.new_doc("Purchase Order")
		po.append("items", {"item_code": "FUNDA", "qty": 2, "conversion_factor": 10})
		po.append("items", {"item_code": "MICA", "qty": 1, "rate": 7, "conversion_factor": 1})
		last = [frappe._dict(name="FUNDA", last_purchase_rate=3)]
		with (
			patch.object(documentos.frappe, "get_all", return_value=last),
			patch.object(type(po), "calculate_taxes_and_totals", lambda self: None),
		):
			documentos._last_purchase_rates(po)
		self.assertEqual([r.rate for r in po.items], [30, 7])


STOCK_MANAGER = "documentos-stock@example.com"

_PO = Path(__file__).resolve().parents[1] / "locale" / "es.po"


def _spanish():
	"""The worker's words from crm/locale/es.po: the test needs no compiled .mo catalogue."""
	text = _PO.read_text(encoding="utf-8")
	return dict(re.findall(r'^msgid "(.*)"\nmsgstr "(.*)"$', text, flags=re.M))


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestDocumentosStock(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		if "erpnext" not in frappe.get_installed_apps():
			self.skipTest("ERPNext is not installed")
		self.company = frappe.db.get_single_value("Global Defaults", "default_company") or next(
			iter(frappe.get_all("Company", pluck="name", limit=1)), None
		)
		if not self.company:
			self.skipTest("this site has no company")
		self.abbr = frappe.get_cached_value("Company", self.company, "abbr")
		self.key = frappe.generate_hash(length=6).upper()
		self.centro = self._warehouse(f"Centro {self.key}")
		self.bodega = self._warehouse(f"Bodega {self.key}")
		self.item_a = self._item("A")
		self.item_b = self._item("B")
		# A count posts against a Balance Sheet account when the site has no stock ledger yet
		# (ERPNext treats it as an opening entry); Temporary Opening always qualifies.
		self.opening_account = frappe.db.get_value(
			"Account", {"company": self.company, "account_type": "Temporary", "is_group": 0}, "name"
		)
		if not self.opening_account:
			self.skipTest("this company has no Temporary Opening account")
		self.fresh_ledger = not frappe.db.sql("select name from `tabStock Ledger Entry` limit 1")
		words = _spanish()
		self.translate = patch.object(documentos, "_", side_effect=lambda s: words.get(s, s))
		self.translate.start()

	def _stock_adjustment_default(self):
		# A count takes the company's default Stock Adjustment account, as Desk does; a bare
		# test company (the CI image's) may have the account but not the default.
		if frappe.get_cached_value("Company", self.company, "stock_adjustment_account"):
			return
		account = frappe.db.get_value(
			"Account",
			{"company": self.company, "account_type": "Stock Adjustment", "is_group": 0},
			"name",
		)
		if not account:
			self.skipTest("this company has no Stock Adjustment account")
		frappe.db.set_value("Company", self.company, "stock_adjustment_account", account)
		frappe.clear_document_cache("Company", self.company)
		self.addCleanup(
			lambda: (
				frappe.db.set_value("Company", self.company, "stock_adjustment_account", None),
				frappe.clear_document_cache("Company", self.company),
			)
		)

	def tearDown(self):
		self.translate.stop()
		frappe.set_user("Administrator")
		super().tearDown()

	def _warehouse(self, name):
		parent = frappe.db.get_value("Warehouse", {"company": self.company, "is_group": 1}, "name")
		doc = frappe.get_doc(
			{
				"doctype": "Warehouse",
				"warehouse_name": name,
				"company": self.company,
				**({"parent_warehouse": parent} if parent else {}),
			}
		).insert(ignore_permissions=True)
		self.assertEqual(doc.name, f"{name} - {self.abbr}")
		return doc.name

	def _item(self, suffix):
		return (
			frappe.get_doc(
				{
					"doctype": "Item",
					"item_code": f"DOCS-STK-{self.key}-{suffix}",
					"item_name": f"Tornillo {suffix}",
					"item_group": "All Item Groups",
					"stock_uom": "Nos",
					"is_stock_item": 1,
					"valuation_rate": 10,
				}
			)
			.insert(ignore_permissions=True)
			.name
		)

	def _stock_manager(self):
		if not frappe.db.exists("User", STOCK_MANAGER):
			frappe.get_doc(
				{
					"doctype": "User",
					"email": STOCK_MANAGER,
					"first_name": "Almacenista",
					"last_name": "Documentos",
					"send_welcome_email": 0,
					"user_type": "System User",
				}
			).insert(ignore_permissions=True)
		user = frappe.get_doc("User", STOCK_MANAGER)
		user.set("roles", [])
		for role in ("Stock Manager", "Stock User"):
			user.append("roles", {"role": role})
		user.set("block_modules", [])
		user.save(ignore_permissions=True)
		return STOCK_MANAGER

	def _reconciliation(self, items, purpose="Stock Reconciliation"):
		return frappe.get_doc(
			{
				"doctype": "Stock Reconciliation",
				"company": self.company,
				"purpose": purpose,
				"set_warehouse": self.centro,
				"expense_account": self.opening_account,
				"items": [
					{"item_code": code, "warehouse": self.centro, "qty": qty, "valuation_rate": 10}
					for code, qty in items
				],
			}
		).insert(ignore_permissions=True)

	def test_store_names_drop_the_company_suffix(self):
		self.assertEqual(documentos._store(self.centro), f"Centro {self.key}")
		self.assertEqual(documentos._store("Bodega - Norte - DM"), "Bodega - Norte")
		self.assertEqual(documentos._store("Stores"), "Stores")
		self.assertEqual(documentos._store(None), "")

	def test_stock_entry_rows_read_by_purpose_and_stores_never_the_id(self):
		if not frappe.db.exists("Stock Entry Type", "Material Transfer"):
			self.skipTest("this site has no «Material Transfer» stock entry type")
		entry = frappe.get_doc(
			{
				"doctype": "Stock Entry",
				"stock_entry_type": "Material Transfer",
				"purpose": "Material Transfer",
				"company": self.company,
				"from_warehouse": self.centro,
				"to_warehouse": self.bodega,
				"items": [
					{
						"item_code": self.item_a,
						"qty": 2,
						"uom": "Nos",
						"conversion_factor": 1,
						"s_warehouse": self.centro,
						"t_warehouse": self.bodega,
						"basic_rate": 10,
					}
				],
			}
		).insert(ignore_permissions=True)
		frappe.set_user(self._stock_manager())
		page = documentos.rows("Stock Entry", filters=[["name", "=", entry.name]])
		self.assertEqual([r["name"] for r in page["rows"]], [entry.name])
		row = page["rows"][0]
		self.assertEqual(row["title"], f"Traspaso · Centro {self.key} → Bodega {self.key}")
		self.assertNotIn(entry.name, row["title"])
		self.assertNotIn("lines", row)  # only lists that count their rows
		for field in ("purpose", "from_warehouse", "to_warehouse"):
			self.assertIn(field, row["fields"])
		# The palette and the record header read the same title.
		found = [r for r in documentos.search(f"Centro {self.key}") if r["name"] == entry.name]
		self.assertEqual(found[0]["title"], row["title"])
		self.assertEqual(documentos.record("Stock Entry", entry.name)["header"]["title"], row["title"])

	def test_stock_rows_carry_what_moved_and_the_row_stores_when_the_header_has_none(self):
		if not frappe.db.exists("Stock Entry Type", "Material Receipt"):
			self.skipTest("this site has no «Material Receipt» stock entry type")
		entry = frappe.get_doc(
			{
				"doctype": "Stock Entry",
				"stock_entry_type": "Material Receipt",
				"purpose": "Material Receipt",
				"company": self.company,
				"items": [
					{
						"item_code": code,
						"qty": 1,
						"uom": "Nos",
						"conversion_factor": 1,
						"t_warehouse": self.centro,
						"basic_rate": 10,
					}
					for code in (self.item_a, self.item_b)
				],
			}
		).insert(ignore_permissions=True)
		# Desk's form copies a lone store to the header; an import or the lab does not.
		frappe.db.set_value("Stock Entry", entry.name, {"from_warehouse": None, "to_warehouse": None})
		count = self._reconciliation([(self.item_a, 5)])
		frappe.set_user(self._stock_manager())
		row = documentos.rows(
			"Stock Entry", filters=[["name", "=", entry.name]], fields=["purpose", "_items"]
		)["rows"][0]
		self.assertEqual(row["items"]["count"], 2)
		self.assertEqual(
			row["items"]["first"][0]["name"], frappe.db.get_value("Item", self.item_a, "item_name")
		)
		self.assertEqual(row["items"]["source"], "")
		self.assertEqual(row["items"]["target"], self.centro)
		ajuste = documentos.rows(
			"Stock Reconciliation", filters=[["name", "=", count.name]], fields=["_items"]
		)["rows"][0]
		self.assertEqual(ajuste["items"]["target"], self.centro)
		# An Ajuste's rows say what the count found and moved; another document's do not.
		self.assertNotIn(
			"current_qty", documentos._items(frappe.get_doc("Stock Entry", entry.name))["rows"][0]
		)

	def test_a_count_row_says_the_quantity_on_hand_and_what_it_moved(self):
		count = self._reconciliation([(self.item_a, 7)])
		frappe.set_user(self._stock_manager())
		items = documentos.record("Stock Reconciliation", count.name)["items"]
		self.assertEqual(items["fieldname"], "items")
		row = items["rows"][0]
		# The row carries the before, the after and the difference, not only the count.
		self.assertEqual(row["warehouse"], self.centro)
		self.assertEqual(float(row["current_qty"]), 0.0)
		self.assertEqual(float(row["qty"]), 7.0)
		self.assertEqual(float(row["quantity_difference"]), 7.0)
		self.assertEqual(float(row["amount_difference"]), 70.0)  # _reconciliation values at 10

	def test_a_count_header_reads_the_amount_it_moved(self):
		count = self._reconciliation([(self.item_a, 7)])
		frappe.set_user(self._stock_manager())
		header = documentos.record("Stock Reconciliation", count.name)["header"]
		# The hero amount is the movement, not the value the count left behind.
		self.assertEqual(float(header["amount"]), 70.0)

	def test_reconciliation_rows_say_the_store_and_count_only_their_own_rows(self):
		two = self._reconciliation([(self.item_a, 5), (self.item_b, 3)])
		one = self._reconciliation([(self.item_a, 7)], purpose="Opening Stock")
		frappe.set_user(self._stock_manager())
		page = documentos.rows("Stock Reconciliation", filters=[["name", "=", two.name]])
		self.assertEqual([r["name"] for r in page["rows"]], [two.name])
		self.assertEqual(page["rows"][0]["title"], f"Ajuste · Centro {self.key}")
		self.assertEqual(page["rows"][0]["lines"], 2)
		both = documentos.rows("Stock Reconciliation", filters=[["name", "in", [two.name, one.name]]])
		by_name = {r["name"]: r for r in both["rows"]}
		self.assertEqual(by_name[two.name]["lines"], 2)
		self.assertEqual(by_name[one.name]["lines"], 1)
		self.assertEqual(by_name[one.name]["title"], f"Inventario inicial · Centro {self.key}")

	def test_a_new_ajuste_starts_as_a_count_and_its_rows_take_its_store(self):
		frappe.set_user(self._stock_manager())
		blank = documentos.draft("Stock Reconciliation")
		self.assertEqual(blank["doc"]["purpose"], "Stock Reconciliation")
		self.assertEqual(blank["title"], "Ajuste")
		shape = documentos.form("Stock Reconciliation", fields=["purpose", "set_warehouse"])
		self.assertEqual([f["fieldname"] for f in shape["fields"]], ["purpose", "set_warehouse"])
		self.assertEqual(shape["items"]["fieldname"], "items")
		values = {
			"company": self.company,
			"set_warehouse": self.centro,
			"items": [{"item_code": self.item_a, "qty": 4}, {"item_code": self.item_b, "qty": 6}],
		}
		if self.fresh_ledger:  # see setUp: Stock Adjustment is refused before the first ledger entry
			values["expense_account"] = self.opening_account
		else:
			self._stock_adjustment_default()
		made = documentos.save("Stock Reconciliation", values=values)
		self.assertEqual(made["docstatus"], 0)
		doc = frappe.get_doc("Stock Reconciliation", made["name"])
		self.assertEqual(doc.owner, STOCK_MANAGER)
		self.assertEqual(doc.purpose, "Stock Reconciliation")
		self.assertEqual([r.warehouse for r in doc.items], [self.centro, self.centro])
		self.assertEqual([r.qty for r in doc.items], [4, 6])
		header = documentos.record("Stock Reconciliation", doc.name)["header"]
		self.assertEqual(header["title"], f"Ajuste · Centro {self.key}")

	def test_an_opening_count_takes_the_temporary_opening_account_as_desk_does(self):
		frappe.set_user(self._stock_manager())
		made = documentos.save(
			"Stock Reconciliation",
			values={
				"company": self.company,
				"purpose": "Opening Stock",
				"set_warehouse": self.bodega,
				"items": [{"item_code": self.item_a, "qty": 9}],
			},
		)
		doc = frappe.get_doc("Stock Reconciliation", made["name"])
		self.assertEqual(doc.purpose, "Opening Stock")
		self.assertEqual(doc.expense_account, self.opening_account)
		self.assertEqual(doc.items[0].warehouse, self.bodega)
		self.assertEqual(
			documentos.record("Stock Reconciliation", doc.name)["header"]["title"],
			f"Inventario inicial · Bodega {self.key}",
		)

	def test_an_ajuste_from_producto_takes_its_stores_company_and_keeps_the_motivo(self):
		# Producto's «Ajustar existencia» sheet sends the store, never the company.
		frappe.set_user(self._stock_manager())
		made = documentos.save(
			"Stock Reconciliation",
			values={
				"purpose": "Opening Stock",
				"set_warehouse": self.bodega,
				"items": [{"item_code": self.item_a, "qty": 3}],
			},
			comment="Motivo: Conteo físico",
		)
		doc = frappe.get_doc("Stock Reconciliation", made["name"])
		self.assertEqual(doc.docstatus, 0)
		self.assertEqual(doc.company, frappe.db.get_value("Warehouse", self.bodega, "company"))
		notes = frappe.get_all(
			"Comment",
			filters={
				"reference_doctype": "Stock Reconciliation",
				"reference_name": doc.name,
				"comment_type": "Comment",
			},
			pluck="content",
		)
		self.assertEqual(notes, ["Motivo: Conteo físico"])

	def test_a_stock_draft_skips_the_sales_totals_calculator(self):
		# ERPNext's taxes-and-totals reads item rates a stock row does not have.
		frappe.set_user("Administrator")
		doc = frappe.new_doc("Stock Reconciliation")
		doc.company = self.company
		documentos._apply(
			doc, {"set_warehouse": self.centro, "items": [{"item_code": self.item_a, "qty": 1}]}
		)
		self.assertEqual(doc.items[0].warehouse, self.centro)


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestVentasWithoutERPNext(IntegrationTestCase):
	def test_readers_answer_unavailable_without_erpnext(self):
		with patch.object(ventas, "_erpnext", return_value=False):
			self.assertEqual(ventas.cadena("Sales Order", "X"), {"available": False, "steps": []})
			self.assertEqual(ventas.atribucion("Sales Order", "X"), {"available": False})
			self.assertFalse(ventas.origen("Sales Order", "X")["available"])
			self.assertEqual(ventas.estado_de_cuenta("X"), {"available": False})

	def test_only_sales_documents_have_a_chain(self):
		if not ventas._erpnext():
			self.skipTest("ERPNext is not installed")
		with self.assertRaises(frappe.ValidationError):
			ventas.cadena("Note", "x")

	def test_datos_reads_a_word_list_as_words_not_as_a_record(self):
		from crm.api import documentos

		field = frappe._dict(fieldname="gender", fieldtype="Link", label="Gender", options="Gender", hidden=0)
		doc = _employee([field])
		doc.gender, doc._rows["gender"] = "Male", "Male"
		with patch.object(documentos, "_", side_effect=lambda text, *args, **kwargs: f"es:{text}"):
			row = documentos._data_fields(doc)[0]
		self.assertEqual((row["title"], row["options"]), ("es:Male", None))

	def test_a_price_names_its_list_and_a_sale_does_not(self):
		from crm.api import documentos

		field = frappe._dict(
			fieldname="price_list", fieldtype="Link", label="Price List", options="Price List", hidden=0
		)
		doc = _employee([field])
		doc.price_list, doc._rows["price_list"] = "Mostrador", "Mostrador"
		for doctype, shown in (("Item Price", ["Mostrador"]), ("Sales Invoice", [])):
			doc.doctype = doctype
			with patch.object(documentos, "_link_title", side_effect=lambda _doctype, value: value):
				self.assertEqual([row["title"] for row in documentos._data_fields(doc)], shown)
		if not documentos._exists("Item Price"):
			self.skipTest("ERPNext is not installed")
		meta = frappe.get_meta("Item Price")
		facets = documentos._floor_facets(meta, documentos._display(meta))
		self.assertIn("price_list", [facet["fieldname"] for facet in facets])

	def test_a_list_never_shows_the_pattern_of_its_names(self):
		from crm.api import documentos

		checked = 0
		for doctype in ("Attendance", "Payment Request", "Supplier Quotation"):
			if not documentos._exists(doctype):
				continue
			meta = frappe.get_meta(doctype)
			display = documentos._display(meta)
			shown = documentos._list_fields(meta) + [
				col["fieldname"]
				for col in documentos._floor_columns(meta, display) + documentos._floor_facets(meta, display)
			]
			self.assertNotIn("naming_series", shown)
			checked += 1
		if not checked:
			self.skipTest("ERPNext is not installed")

	def test_a_moment_kept_as_text_reads_as_a_date(self):
		from crm.api import documentos

		field = frappe._dict(fieldname="last_login", fieldtype="Read Only", label="Last Login", hidden=0)
		doc = _employee([field])
		for value, kind in (("2026-12-07 02:55:15.193121", "Datetime"), ("2026-12-07", "Read Only")):
			doc.last_login = doc._rows["last_login"] = value
			self.assertEqual(documentos._data_fields(doc)[0]["fieldtype"], kind)

	def test_datos_skips_a_field_desk_shows_only_under_an_off_switch(self):
		from crm.api import documentos

		def df(fieldname, fieldtype="Data", depends_on=None):
			return frappe._dict(
				fieldname=fieldname,
				fieldtype=fieldtype,
				label=fieldname,
				depends_on=depends_on,
				hidden=0,
				options="Faltante\nCompleto" if fieldtype == "Select" else None,
			)

		class Doc:
			def __init__(self, **values):
				self.__dict__.update(values)

			def get(self, key, default=None):
				return self.__dict__.get(key, default)

		doc = Doc(
			doctype="Sales Invoice", is_financed=0, financing_compliance="Faltante", remarks="En la tarde"
		)
		doc.meta = frappe._dict(
			fields=[
				df("is_financed", "Check"),
				df("financing_compliance", "Select", "eval:doc.is_financed"),
				df("remarks"),
			]
		)
		self.assertEqual([f["fieldname"] for f in documentos._data_fields(doc)], ["remarks"])
		doc.is_financed = 1  # financed: «Cumplimiento» is real information again
		self.assertIn("financing_compliance", [f["fieldname"] for f in documentos._data_fields(doc)])


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestVentasChain(IntegrationTestCase):
	"""One real chain on the test company: Cotización → Pedido → Entrega → Factura → Cobro."""

	def setUp(self):
		frappe.set_user("Administrator")
		if not ventas._erpnext():
			self.skipTest("ERPNext is not installed")
		company = frappe.db.get_single_value("Global Defaults", "default_company") or frappe.db.get_value(
			"Company", {}, "name"
		)
		if not company:
			self.skipTest("No company on this site")
		self.company = company
		self.customer = self._customer("Cliente cadena D2")
		self.item = self._item("D2-SERVICIO", "Servicio de prueba D2")

	def _customer(self, name):
		if frappe.db.exists("Customer", name):
			return name
		return (
			frappe.get_doc({"doctype": "Customer", "customer_name": name, "customer_type": "Individual"})
			.insert(ignore_permissions=True)
			.name
		)

	def _item(self, code, name):
		if frappe.db.exists("Item", code):
			return code
		group = frappe.db.get_value("Item Group", {"is_group": 0}, "name") or "All Item Groups"
		return (
			frappe.get_doc(
				{
					"doctype": "Item",
					"item_code": code,
					"item_name": name,
					"item_group": group,
					"stock_uom": frappe.db.get_value("UOM", {}, "name") or "Nos",
					"is_stock_item": 0,
				}
			)
			.insert(ignore_permissions=True)
			.name
		)

	def _quotation(self):
		q = frappe.get_doc(
			{
				"doctype": "Quotation",
				"quotation_to": "Customer",
				"party_name": self.customer,
				"company": self.company,
				"transaction_date": nowdate(),
				"valid_till": add_days(nowdate(), 10),
				"items": [{"item_code": self.item, "qty": 2, "rate": 150}],
			}
		)
		q.insert(ignore_permissions=True)
		q.submit()
		return q

	def _chain(self):
		from erpnext.accounts.doctype.payment_entry.payment_entry import get_payment_entry
		from erpnext.selling.doctype.quotation.quotation import make_sales_order
		from erpnext.selling.doctype.sales_order.sales_order import make_delivery_note
		from erpnext.stock.doctype.delivery_note.delivery_note import make_sales_invoice

		try:
			q = self._quotation()
			so = make_sales_order(q.name)
			so.delivery_date = add_days(nowdate(), 3)
			so.insert(ignore_permissions=True)
			so.submit()
			dn = make_delivery_note(so.name)
			dn.insert(ignore_permissions=True)
			dn.submit()
			si = make_sales_invoice(dn.name)
			si.insert(ignore_permissions=True)
			si.submit()
			pe = get_payment_entry("Sales Invoice", si.name)
			pe.reference_no = "D2-TEST"
			pe.reference_date = nowdate()
			pe.paid_amount = pe.received_amount = 100
			pe.references[0].allocated_amount = 100
			pe.insert(ignore_permissions=True)
		except frappe.ValidationError as e:  # a test site without accounts set up for sales
			self.skipTest(f"Sales chain cannot be built on this site: {e}")
		return q, so, dn, si, pe

	def test_the_chain_reads_the_same_from_every_step(self):
		q, so, dn, si, pe = self._chain()
		for doctype, name, current in (
			("Quotation", q.name, "cotizacion"),
			("Sales Order", so.name, "pedido"),
			("Delivery Note", dn.name, "entrega"),
			("Sales Invoice", si.name, "factura"),
			("Payment Entry", pe.name, "cobro"),
		):
			with self.subTest(doctype=doctype):
				steps = ventas.cadena(doctype, name)["steps"]
				self.assertEqual(
					[s["key"] for s in steps], ["cotizacion", "pedido", "entrega", "factura", "cobro"]
				)
				self.assertEqual([s["key"] for s in steps if s["current"]], [current])
				by_key = {s["key"]: s for s in steps}
				self.assertEqual([d["name"] for d in by_key["factura"]["docs"]], [si.name])
				self.assertEqual(by_key["pedido"]["state"], "done")
				# The draft payment is a draft, and the invoice is still owed: partial.
				self.assertEqual(by_key["cobro"]["state"], "draft")
				# Titles are the customer, never the ID.
				self.assertEqual(by_key["pedido"]["docs"][0]["title"], "Cliente cadena D2")

	def test_a_new_order_starts_its_chain_at_the_order(self):
		so = frappe.get_doc(
			{
				"doctype": "Sales Order",
				"customer": self.customer,
				"company": self.company,
				"transaction_date": nowdate(),
				"delivery_date": add_days(nowdate(), 2),
				"items": [{"item_code": self.item, "qty": 1, "rate": 50}],
			}
		).insert(ignore_permissions=True)
		steps = ventas.cadena("Sales Order", so.name)["steps"]
		self.assertEqual([s["key"] for s in steps], ["pedido", "entrega", "factura", "cobro"])
		self.assertEqual(steps[0]["state"], "draft")
		self.assertEqual({s["state"] for s in steps[1:]}, {"none"})

	def test_attribution_names_the_channel_seller_and_steps(self):
		q, so, dn, si, pe = self._chain()
		out = ventas.atribucion("Sales Invoice", si.name)
		self.assertTrue(out["available"])
		self.assertEqual(out["canal"]["kind"], "mostrador")
		self.assertEqual(out["vendedor"]["kind"], "captura")
		self.assertNotIn("@", out["vendedor"]["people"][0]["name"])
		steps = {p["step"] for p in out["pasos"]}
		self.assertTrue({"cotizacion", "pedido", "entrega", "factura"} <= steps)
		confirmed = next(p for p in out["pasos"] if p["step"] == "factura")
		# «Confirmó» reads the Version that moved docstatus 0 → 1; a test site may not
		# write Versions on submit, so pin the reader with one written by hand.
		if not frappe.db.exists("Version", {"ref_doctype": "Sales Invoice", "docname": si.name}):
			frappe.get_doc(
				{
					"doctype": "Version",
					"ref_doctype": "Sales Invoice",
					"docname": si.name,
					"data": frappe.as_json({"changed": [["docstatus", 0, 1]], "added": [], "removed": []}),
				}
			).insert(ignore_permissions=True)
			out = ventas.atribucion("Sales Invoice", si.name)
			confirmed = next(p for p in out["pasos"] if p["step"] == "factura")
		self.assertIn("confirmed_by", confirmed)
		self.assertNotIn("@", confirmed["confirmed_by"])
		panel = ventas.origen("Sales Order", so.name)
		self.assertEqual(len(panel["steps"]), 5)
		self.assertIn("canal", panel)

	def test_a_web_order_reads_as_the_online_store(self):
		if not frappe.get_meta("Sales Order").has_field("is_storefront_order"):
			self.skipTest("No storefront fields on this site")
		so = frappe.get_doc(
			{
				"doctype": "Sales Order",
				"customer": self.customer,
				"company": self.company,
				"transaction_date": nowdate(),
				"delivery_date": add_days(nowdate(), 2),
				"items": [{"item_code": self.item, "qty": 1, "rate": 50}],
			}
		).insert(ignore_permissions=True)
		frappe.db.set_value("Sales Order", so.name, "is_storefront_order", 1)
		self.assertEqual(ventas.atribucion("Sales Order", so.name)["canal"]["kind"], "web")

	def test_estado_de_cuenta_and_a_draft_cobro(self):
		q, so, dn, si, pe = self._chain()
		state = ventas.estado_de_cuenta(self.customer)
		self.assertIn(si.name, [i["name"] for i in state["invoices"]])
		self.assertGreater(state["owed"], 0)
		draft = ventas.registrar_cobro(si.name, amount=50, reference_no="D2-BOT")
		self.assertEqual(draft["docstatus"], 0)
		self.assertEqual(flt(draft["amount"]), 50)
		self.assertTrue(draft["route"].startswith("/documentos/cobros/"))
		with self.assertRaises(frappe.ValidationError):
			ventas.registrar_cobro(si.name, amount=0)

	def _account(self, name, account_type):
		found = frappe.db.get_value(
			"Account", {"company": self.company, "account_name": name, "is_group": 0}, "name"
		)
		if found:
			return found
		parent = frappe.db.get_value(
			"Account",
			{"company": self.company, "root_type": "Asset", "is_group": 1, "parent_account": ["is", "set"]},
		)
		return (
			frappe.get_doc(
				{
					"doctype": "Account",
					"company": self.company,
					"account_name": name,
					"parent_account": parent,
					"account_type": account_type,
				}
			)
			.insert(ignore_permissions=True)
			.name
		)

	def _mode(self, name, kind, account):
		if not frappe.db.exists("Mode of Payment", name):
			frappe.get_doc({"doctype": "Mode of Payment", "mode_of_payment": name, "type": kind}).insert(
				ignore_permissions=True
			)
		mode = frappe.get_doc("Mode of Payment", name)
		mode.accounts = [row for row in mode.accounts if row.company != self.company]
		mode.append("accounts", {"company": self.company, "default_account": account})
		mode.save(ignore_permissions=True)
		return name

	def test_a_cash_cobro_goes_to_the_till_and_needs_no_bank_reference(self):
		q, so, dn, si, pe = self._chain()
		bank = self._account("Banco D2", "Bank")
		till = self._account("Caja D2", "Cash")
		frappe.db.set_value("Company", self.company, "default_bank_account", bank)
		cash = self._mode("Efectivo D2", "Cash", till)
		transfer = self._mode("Transferencia D2", "Bank", bank)
		# the invoice maps to the company's bank account; cash moves it to the till
		draft = ventas.registrar_cobro(si.name, amount=40, mode_of_payment=cash)
		pay = frappe.get_doc("Payment Entry", draft["name"])
		self.assertEqual((pay.docstatus, pay.mode_of_payment, pay.paid_to), (0, cash, till))
		self.assertEqual(pay.paid_to_account_type, "Cash")
		self.assertFalse(pay.reference_no)
		self.assertEqual(flt(pay.paid_amount), 40)
		# a transfer stays on the bank and still needs its reference
		with self.assertRaises(frappe.ValidationError):
			ventas.registrar_cobro(si.name, amount=40, mode_of_payment=transfer)
		wired = ventas.registrar_cobro(si.name, amount=40, mode_of_payment=transfer, reference_no="SPEI-1")
		self.assertEqual(frappe.db.get_value("Payment Entry", wired["name"], "paid_to"), bank)

	def test_the_account_the_worker_picked_stays_when_the_way_of_paying_changes(self):
		from crm.api import documentos

		q, so, dn, si, pe = self._chain()
		bank = self._account("Banco D2", "Bank")
		till = self._account("Caja D2", "Cash")
		other = self._account("Caja chica D2", "Cash")
		frappe.db.set_value("Company", self.company, "default_bank_account", bank)
		cash = self._mode("Efectivo D2", "Cash", till)
		source = {"make": "payment", "doctype": "Sales Invoice", "name": si.name}
		saved = documentos.save(
			"Payment Entry", values={"mode_of_payment": cash, "paid_to": other}, source=source
		)
		self.assertEqual(frappe.db.get_value("Payment Entry", saved["name"], "paid_to"), other)
		# the same way of paying saved again moves nothing
		again = documentos.save("Payment Entry", values={"mode_of_payment": cash}, name=saved["name"])
		self.assertEqual(frappe.db.get_value("Payment Entry", again["name"], "paid_to"), other)
