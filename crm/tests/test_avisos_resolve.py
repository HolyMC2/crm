"""Avisos resolver: every known source opens where it is settled, and only for who may open it."""

from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

import frappe
from frappe.tests import IntegrationTestCase

from crm.api import avisos as api
from crm.avisos import kinds, resolve, stream
from crm.tests.test_avisos import ANA, BETO, ensure_user, log
from crm.tests.test_avisos_kinds import RECORDLESS_NOTICES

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
		"""The row a public form submission stored before the actor was written in the reader's
		language: sender Guest, actor «Guest» or «Form «…»» in the visitor's language."""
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
