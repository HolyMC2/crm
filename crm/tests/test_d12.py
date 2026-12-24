# ci: shell-apis
"""Automatizaciones nativas (Shell D12): avisos, reglas, repetir y aprobaciones en palabras, pickers only (never code from the client), owner-only writes, refusals in Spanish."""

import json
from unittest import TestCase, skipIf
from unittest.mock import patch

try:
	import frappe
	from frappe.tests import IntegrationTestCase

	from crm.api import automatizaciones as auto
	from crm.api import correo, documentos, impresion, masivo, scripts
	from crm.tests.shop_region import shop_in

	HAS_FRAPPE = True
except ImportError:  # bench-free run
	HAS_FRAPPE = False
	IntegrationTestCase = TestCase


ROLE = "D12 Automatizaciones Test"

EMAIL = "d12-automatizaciones@example.com"


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestPalabras(IntegrationTestCase):
	"""The words and the generated expressions, without writing anything."""

	def test_events_read_as_sentences(self):
		self.assertEqual(auto.frase_evento("New", "Sales Invoice"), "Al crear una factura")
		self.assertEqual(auto.frase_evento("Submit", "Sales Order"), "Al confirmar un pedido")
		self.assertEqual(
			auto.frase_evento("Days Before", "Sales Invoice", "Fecha de vencimiento", 3),
			"3 días antes de la fecha de vencimiento",
		)
		self.assertEqual(
			auto.frase_evento("Days After", "Sales Invoice", "Entrega", 1),
			"1 día después de la fecha «Entrega»",
		)
		self.assertEqual(auto.frase_evento("Value Change", "Note", "Estado"), "Cuando cambia estado")
		self.assertEqual(auto.frase_evento("Value Change", "Note", "RFC"), "Cuando cambia RFC")

	def test_english_subjects_read_as_the_event_sentence(self):
		cuando = "Al confirmar un resultado de capacitación"
		for subject in (
			"{{ doc.name }} has been received",
			"Número has been received",
			"Training Scheduled",
			"New {{ doc.doctype }} #{{ doc.name }}",
			"Expense Claim Approved",
			"New Fiscal Year {{ doc.name }} - Review Required",
		):
			with self.subTest(subject=subject):
				self.assertTrue(auto.parece_ingles(subject))
				self.assertEqual(auto.titulo_aviso(subject, subject, cuando), (cuando, subject))
		for subject in (
			"Factura vencida de {{ doc.customer }}",
			"Nueva factura",
			"Retención por pagar",
			"Hola",
		):
			with self.subTest(subject=subject):
				self.assertFalse(auto.parece_ingles(subject))
				self.assertEqual(auto.titulo_aviso(subject, subject, cuando), (subject, None))
		# A subject `_()` translated keeps the translation; no subject reads as the event.
		self.assertEqual(auto.titulo_aviso("New Lead", "Nuevo prospecto", cuando), ("Nuevo prospecto", None))
		self.assertEqual(auto.titulo_aviso("", "", cuando), (cuando, None))
		# A tag and a placeholder only says nothing: the event sentence.
		self.assertEqual(
			auto.titulo_aviso("[Error] {{ doc.title }}", "[Error] {{ doc.title }}", cuando), (cuando, None)
		)
		self.assertEqual(
			auto.titulo_aviso("[Aviso] Factura vencida", "[Aviso] Factura vencida", cuando)[0],
			"[Aviso] Factura vencida",
		)
		# The owner's «Asunto:» line only when it reads in Spanish and has no «…».
		self.assertFalse(auto.asunto_legible("Número has been received"))
		self.assertFalse(auto.asunto_legible("Factura … vencida"))
		self.assertTrue(auto.asunto_legible("Factura vencida de Cliente"))

	def test_rules_read_as_sentences(self):
		self.assertEqual(
			auto.frase_regla("Warranty Claim", "Round Robin", ["Ana", "Beto"]),
			"Las garantías se reparten por turnos entre Ana y Beto",
		)
		self.assertEqual(
			auto.frase_regla("Sales Order", "Load Balancing", ["Ana"], "Estado es Abierto"),
			"Los pedidos cuando Estado es Abierto se reparten al que tenga menos pendientes entre Ana",
		)

	def test_the_condition_is_one_comparison_with_an_escaped_literal(self):
		hostile = 'x" or __import__("os").system("id") or "'
		expression = auto.condicion_python("status", hostile)
		self.assertEqual(auto.leer_condicion(expression), ("status", hostile))
		# It stays a comparison of the field with that exact text.
		self.assertTrue(frappe.safe_eval(expression, None, {"status": hostile}))
		self.assertFalse(frappe.safe_eval(expression, None, {"status": "x"}))
		self.assertEqual(auto.condicion_python("public", 1), "public == 1")
		for fieldname in ("__import__('os')", "a b", "Status", "", None):
			with self.subTest(fieldname=fieldname), self.assertRaises(frappe.ValidationError):
				auto.condicion_python(fieldname, "x")
		with self.assertRaises(frappe.ValidationError):
			auto.condicion_python("status", ["x"])

	def test_a_message_becomes_jinja_only_from_known_fields(self):
		meta = frappe.get_meta("Note")
		text = auto._plantilla(meta, "Hola {{ frappe.db.sql('x') }} {% if 1 %} [title] [nada]")
		self.assertNotIn("{{ frappe", text)
		self.assertNotIn("{%", text)
		self.assertIn('{{ doc.title or "" }}', text)
		self.assertIn("[nada]", text)

	def test_jinja_is_shown_as_words(self):
		meta = frappe.get_meta("Note")
		words = auto._texto_plantilla(meta, "Nota {{ doc.title }} {% if x %}lista{% endif %}")
		self.assertEqual(words, "Nota {0} lista".format(auto._label(meta, "title")))
		self.assertNotIn("{", words)

	def test_workflow_rows_open_the_shell_record(self):
		self.assertEqual(
			auto.ruta("Purchase Order", "PUR-ORD 1/2"),
			"/crm/documentos/tipo/Purchase%20Order/PUR-ORD%201%2F2",
		)
		self.assertEqual(auto.tono("Aprobar"), "filled")
		self.assertEqual(auto.tono("Reject"), "danger")
		self.assertEqual(auto.tono("Revisar"), "tonal")

	def test_pending_row_names_each_action(self):
		self.assertEqual(auto.acciones_texto(["Aprobar", "Rechazar"]), "Acciones: Aprobar · Rechazar")
		self.assertEqual(auto.acciones_texto(["Aprobar"]), "Acciones: Aprobar")
		self.assertEqual(auto.acciones_texto([]), "")


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestAutomatizaciones(IntegrationTestCase):
	"""Notes stand in for any document; the owner writes, a desk user is refused in Spanish."""

	def setUp(self):
		frappe.set_user("Administrator")
		if not frappe.db.exists("Role", ROLE):
			frappe.get_doc({"doctype": "Role", "role_name": ROLE, "desk_access": 1}).insert(
				ignore_permissions=True
			)
		if not frappe.db.exists("User", EMAIL):
			frappe.get_doc(
				{
					"doctype": "User",
					"email": EMAIL,
					"first_name": "Beto",
					"last_name": "Automatizaciones",
					"send_welcome_email": 0,
					"user_type": "System User",
				}
			).insert(ignore_permissions=True)
		user = frappe.get_doc("User", EMAIL)
		user.set("roles", [])
		user.append("roles", {"role": ROLE})
		user.save(ignore_permissions=True)

	def tearDown(self):
		frappe.set_user("Administrator")

	def _aviso(self, **extra):
		datos = {
			"doctype": "Note",
			"evento": "New",
			"condicion": {"campo": "public", "valor": "1"},
			"destinatarios": {"roles": ["System Manager"], "dueno": 1},
			"canal": "System Notification",
			"asunto": "D12 prueba [title]",
			"mensaje": "Nota nueva: [title]",
		}
		datos.update(extra)
		return datos

	def test_the_owner_creates_an_aviso_from_pickers_and_turns_it_off(self):
		row = auto.crear_aviso(json.dumps(self._aviso()))
		self.assertEqual(row["cuando"], "Al crear una nota")
		self.assertEqual(row["por_donde"], "Aviso en Muelle")
		self.assertIn("el dueño del documento", row["a_quien"])
		doc = frappe.get_doc("Notification", row["name"])
		self.assertEqual(doc.condition_type, "Filters")
		self.assertFalse(doc.condition)
		self.assertEqual(json.loads(doc.filters), [["Note", "public", "=", 1]])
		self.assertIn("doc.title", doc.subject)
		# Frappe 16.60 shows a System Notification's subject and message; older Frappe its own title
		# and message, which carry the same text.
		self.assertTrue(doc.message.startswith("Nota nueva: "), doc.message)
		self.assertIn("doc.title", doc.message)
		if frappe.get_meta("Notification").has_field("notification_title"):
			self.assertEqual(doc.notification_title, doc.subject)
			self.assertEqual(doc.notification_message, doc.message)
		off = auto.activar_aviso(doc.name, 0)
		self.assertFalse(off["activo"])
		self.assertEqual(frappe.db.get_value("Notification", doc.name, "enabled"), 0)
		self.assertIn(doc.name, [a["name"] for a in auto.avisos()["avisos"]])

	def test_pickers_refuse_what_the_doctype_does_not_have(self):
		cases = (
			{"evento": "Submit"},  # a Note is never confirmed
			{"evento": "Method"},
			{"canal": "Slack"},
			{"condicion": {"campo": "public", "valor": "maybe"}},
			{"condicion": {"campo": "no_such_field", "valor": "1"}},
			{"destinatarios": {"roles": ["Guest"]}},
			{"destinatarios": {}},
			{"evento": "Days Before", "campo": "title", "dias": 2},  # not a date
			{"asunto": ""},
		)
		for extra in cases:
			with self.subTest(extra=extra), self.assertRaises(frappe.ValidationError):
				auto.crear_aviso(self._aviso(**extra))

	def test_the_owner_creates_a_rule_with_a_generated_condition(self):
		row = auto.crear_regla(
			{
				"doctype": "Note",
				"modo": "Round Robin",
				"usuarios": [EMAIL],
				"condicion": {"campo": "public", "valor": "1"},
			}
		)
		rule = frappe.get_doc("Assignment Rule", row["name"])
		self.assertEqual(rule.assign_condition, "public == 1")
		self.assertEqual(len(rule.assignment_days), 7)
		self.assertIn("por turnos entre Beto Automatizaciones", row["frase"])
		self.assertFalse(auto.activar_regla(rule.name, 0)["activo"])
		with self.assertRaises(frappe.ValidationError):
			auto.crear_regla({"doctype": "ToDo", "modo": "Round Robin", "usuarios": [EMAIL]})
		with self.assertRaises(frappe.ValidationError):
			auto.crear_regla({"doctype": "Note", "modo": "Round Robin", "usuarios": []})

	def test_a_desk_user_sees_why_and_cannot_write(self):
		frappe.set_user(EMAIL)
		self.assertFalse(auto.avisos()["manager"])
		self.assertTrue(auto.avisos()["motivo"])
		self.assertFalse(auto.reglas()["manager"])
		self.assertFalse(auto.repeticiones()["puede_ver"])
		for call in (
			lambda: auto.crear_aviso(self._aviso()),
			lambda: auto.crear_regla({"doctype": "Note", "modo": "Round Robin", "usuarios": [EMAIL]}),
			lambda: auto.permitir_repeticion("Note"),
			lambda: auto.tipos(),
		):
			with self.assertRaises(frappe.PermissionError):
				call()

	def test_a_doctype_that_does_not_repeat_says_so(self):
		note = frappe.get_doc({"doctype": "Note", "title": "D12 prueba repetir"}).insert()
		answer = auto.repeticion("Note", note.name)
		if frappe.get_meta("Note").allow_auto_repeat:
			self.skipTest("this site lets Notes repeat")
		self.assertFalse(answer["permitido"])
		self.assertIn("todavía no se pueden repetir", answer["motivo"])
		self.assertTrue(answer["puede_permitir"])
		self.assertIsNone(answer["actual"])
		with self.assertRaises(frappe.PermissionError):
			auto.repetir("Note", note.name, "Monthly")

	def test_a_reader_without_write_is_told_why_without_a_permission_message(self):
		# The record page asks motivo_repetir on every open; a «no tiene acceso» toast is not an answer.
		from copy import copy
		from unittest.mock import PropertyMock, patch

		from frappe.permissions import add_permission, update_permission_property

		for doctype in ("Note", "Auto Repeat"):
			add_permission(doctype, ROLE, 0)
			frappe.clear_cache(doctype=doctype)
		update_permission_property("Auto Repeat", ROLE, 0, "create", 1)
		frappe.clear_cache(doctype="Auto Repeat")
		note = frappe.get_doc({"doctype": "Note", "title": "D12 repetir sin escribir", "public": 1}).insert()
		repeatable = copy(frappe.get_meta("Note"))
		repeatable.allow_auto_repeat = 1
		frappe.set_user(EMAIL)
		doc = frappe.get_doc("Note", note.name)
		with patch.object(type(doc), "meta", new_callable=PropertyMock, return_value=repeatable):
			frappe.clear_messages()
			reason = auto.motivo_repetir(doc)
		self.assertEqual(reason, "Tu usuario no puede cambiar este documento.")
		self.assertEqual(frappe.local.message_log, [])

	def test_records_without_a_workflow_have_no_actions(self):
		note = frappe.get_doc({"doctype": "Note", "title": "D12 prueba flujo"}).insert()
		self.assertEqual(auto.transiciones("Note", note.name)["acciones"], [])
		with self.assertRaises(frappe.ValidationError):
			auto.aplicar_transicion("Note", note.name, "Aprobar")

	def _sin_flujo(self, name):
		frappe.set_user("Administrator")
		frappe.db.delete("Workflow Action", {"reference_doctype": "Note"})
		frappe.delete_doc("Workflow", name, force=True, ignore_missing=True)
		frappe.db.commit()

	def _flujo_de_notas(self, datos):
		values, states, actions = auto.aprobacion_valores(datos)
		for state in states:
			frappe.get_doc({"doctype": "Workflow State", "workflow_state_name": state}).insert()
		for action in actions:
			frappe.get_doc({"doctype": "Workflow Action Master", "workflow_action_name": action}).insert()
		flujo = frappe.new_doc("Workflow")
		flujo.update(values)
		# the workflow adds its state field to Note (a schema change commits): take it all back after
		flujo.insert()
		self.addCleanup(self._sin_flujo, flujo.name)
		return flujo

	def test_a_flow_says_each_state_once_whatever_the_roles_that_edit_it(self):
		flujo = self._flujo_de_notas(
			{
				"doctype": "Note",
				"nombre": "D12 estados por puesto",
				"estados": [
					{"nombre": "D12 En fila", "documento": "borrador", "edita": "System Manager"},
					{"nombre": "D12 Vista", "documento": "borrador", "edita": "System Manager"},
				],
				"transiciones": [
					{
						"de": "D12 En fila",
						"accion": "D12 Ver",
						"a": "D12 Vista",
						"rol": "System Manager",
					}
				],
			}
		)
		flujo.append("states", {"state": "D12 En fila", "doc_status": "0", "allow_edit": ROLE})
		flujo.save()
		row = next(f for f in auto.aprobaciones()["flujos"] if f["name"] == flujo.name)
		self.assertEqual(row["estados"], ["D12 En fila", "D12 Vista"])

	def test_a_step_on_the_record_answers_its_bar_and_never_advances_twice(self):
		# states of its own: a state outlives its test (the schema change commits) and the designer
		# test counts «D12 Revisada» as new
		pasos = [("D12 Pendiente", "D12 Visto bueno"), ("D12 Visto bueno", "D12 Aprobada")]
		flujo = self._flujo_de_notas(
			{
				"doctype": "Note",
				"nombre": "D12 notas en dos pasos",
				"estados": [
					{"nombre": n, "documento": "borrador", "edita": "System Manager"}
					for n in ("D12 Pendiente", "D12 Visto bueno", "D12 Aprobada")
				],
				# «Aprobar» twice in a row: a retried step must not take the second one
				"transiciones": [
					{"de": de, "accion": "D12 Aprobar", "a": a, "rol": "System Manager"} for de, a in pasos
				],
			}
		)
		note = frappe.get_doc({"doctype": "Note", "title": "D12 nota en dos pasos"}).insert()
		self.addCleanup(frappe.delete_doc, "Note", note.name, force=True, ignore_missing=True)
		field = flujo.workflow_state_field
		bar = auto.transiciones("Note", note.name)
		self.assertEqual(bar["clave"], "D12 Pendiente")
		self.assertEqual(
			[(a["accion"], a["a"]) for a in bar["acciones"]], [("D12 Aprobar", "D12 Visto bueno")]
		)
		# «Aprobar» follows it, and nothing posts the note: the tap may show the next state
		self.assertEqual([(a["sigue"], a["confirma"]) for a in bar["acciones"]], [(True, False)])
		# a state with another docstatus confirms or cancels the document: its tap waits for the answer
		paper = frappe._dict(
			states=[
				frappe._dict(state="Firmada", doc_status="1"),
				frappe._dict(state="Leída", doc_status="0"),
			],
			transitions=[],
		)
		self.assertEqual(auto._despues(frappe._dict(docstatus=0), paper)[0], {"Firmada"})

		request_id = "d12-paso-" + frappe.generate_hash(length=10)
		step = ("Note", note.name, "D12 Aprobar")
		answer = auto.aplicar_transicion(*step, desde="D12 Pendiente", request_id=request_id)
		# the new bar and what the step changed, so the page reads neither again
		self.assertEqual(answer["barra"]["clave"], "D12 Visto bueno")
		self.assertEqual([a["a"] for a in answer["barra"]["acciones"]], ["D12 Aprobada"])
		# the last step: nothing follows and nobody decides after it, the line its bar will show
		self.assertEqual([(a["sigue"], a["motivo"]) for a in answer["barra"]["acciones"]], [(False, None)])
		self.assertEqual(answer["registro"]["workflow_state"]["value"], "D12 Visto bueno")
		self.assertEqual(answer["registro"]["doc"][field], "D12 Visto bueno")
		self.assertEqual(answer["registro"]["doc"]["docstatus"], 0)
		self.assertTrue(answer["registro"]["actions"]["edit"]["allowed"])
		# the same parts the record page reads, and none for a worker who may not open these here
		bundle = documentos.record("Note", note.name)
		for part in ("header", "fields", "actions", "workflow_state"):
			self.assertEqual(answer["registro"][part], bundle[part])
		with patch.object(documentos, "readable", return_value=False):
			self.assertIsNone(documentos.record_parts(frappe.get_doc("Note", note.name)))
		frappe.db.after_commit.run()  # the answer is kept once the step commits

		# a lost answer's resend gets the first answer, and the note stays one step on
		again = auto.aplicar_transicion(*step, desde="D12 Pendiente", request_id=request_id)
		self.assertEqual(again["barra"]["clave"], "D12 Visto bueno")
		self.assertEqual(frappe.db.get_value("Note", note.name, field), "D12 Visto bueno")
		# a tap shown in the old state is refused, though «Aprobar» is offered from here too
		with self.assertRaises(frappe.TimestampMismatchError):
			auto.aplicar_transicion(*step, desde="D12 Pendiente", request_id=request_id + "-2")
		self.assertEqual(frappe.db.get_value("Note", note.name, field), "D12 Visto bueno")
		# an answer whose bar cannot be built still leaves the step done: the page reads the bar
		with patch.object(documentos, "record_parts", side_effect=frappe.ValidationError("eco")):
			answer = auto.aplicar_transicion(*step, desde="D12 Visto bueno", request_id=request_id + "-3")
		self.assertEqual((answer["barra"], answer["registro"]), (None, None))
		self.assertEqual(answer["estado"], "D12 Aprobada")
		self.assertEqual(frappe.db.get_value("Note", note.name, field), "D12 Aprobada")
		self.assertEqual(auto.transiciones("Note", note.name)["acciones"], [])

	def test_a_workflow_waiting_on_me_is_a_card_the_deck_decides(self):
		datos = {
			"doctype": "Note",
			"nombre": "D12 tarjeta de notas",
			"estados": [
				{"nombre": "D12 Pendiente", "documento": "borrador", "edita": "System Manager"},
				{"nombre": "D12 Aprobada", "documento": "borrador", "edita": "System Manager"},
				{"nombre": "D12 Rechazada", "documento": "borrador", "edita": "System Manager"},
			],
			"transiciones": [
				{
					"de": "D12 Pendiente",
					"accion": "D12 Aprobar",
					"a": "D12 Aprobada",
					"rol": "System Manager",
				},
				{
					"de": "D12 Pendiente",
					"accion": "D12 Rechazar",
					"a": "D12 Rechazada",
					"rol": "System Manager",
				},
			],
		}
		flujo = self._flujo_de_notas(datos)
		note = frappe.get_doc({"doctype": "Note", "title": "D12 nota por decidir"}).insert()
		self.addCleanup(frappe.delete_doc, "Note", note.name, force=True, ignore_missing=True)
		state = note.get(flujo.workflow_state_field)
		self.assertEqual(state, "D12 Pendiente")
		frappe.get_doc(
			{
				"doctype": "Workflow Action",
				"status": "Open",
				"reference_doctype": "Note",
				"reference_name": note.name,
				"workflow_state": state,
			}
		).insert(ignore_permissions=True)
		answer = auto.flujo_aprobaciones(view="decide", limit=20)
		self.assertEqual(answer["key"], auto.flujo_aprobaciones.key)
		row = next(r for r in answer["rows"] if r["name"] == note.name)
		self.assertTrue(row["act"])
		card = row["card"]
		self.assertEqual([o["key"] for o in card["options"]], ["aprobar", "rechazar"])
		self.assertEqual({o["effect"] for o in card["options"]}, {"write"})
		self.assertEqual(card["area"], "operacion")
		try:
			from doco.pendientes import tarjeta
		except ImportError:
			tarjeta = None
		if tarjeta:
			self.assertEqual(tarjeta.problems(card), [])
		# the card id carries the state the card was shown in
		self.assertTrue(row["id"].startswith(f"flujos:Note:{note.name}:"))
		ref = frappe._dict(doctype="Note", name=note.name, pid=row["id"].rsplit(":", 1)[1])
		with self.assertRaises(frappe.ValidationError):
			auto.flujo_aprobaciones.act(ref, "t9", {}, "", "d12-req-1")
		with self.assertRaises(frappe.ValidationError):
			# a card shown in another state never runs this state's actions
			auto.flujo_aprobaciones.act(frappe._dict(ref, pid="otro"), "aprobar", {}, "", "d12-req-3")
		said = auto.flujo_aprobaciones.act(ref, "aprobar", {}, "", "d12-req-2")
		self.assertIn("D12 Aprobada", said["receipt"])
		self.assertEqual(frappe.db.get_value("Note", note.name, flujo.workflow_state_field), "D12 Aprobada")
		answer = auto.flujo_aprobaciones(view="decide", limit=20)
		self.assertNotIn("card", next((r for r in answer["rows"] if r["name"] == note.name), {}))
		# an option other than «aprobar» / «rechazar» is keyed by its own action, wherever it sits
		from types import SimpleNamespace

		otras = [
			SimpleNamespace(action="D12 Revisar", next_state="D12 Pendiente"),
			SimpleNamespace(action="D12 Archivar", next_state="D12 Rechazada"),
		]
		archivar = auto._clave_accion("D12 Archivar")
		self.assertEqual(
			[k for k, _t, _l in auto._opciones(otras)], [auto._clave_accion("D12 Revisar"), archivar]
		)
		self.assertEqual([k for k, _t, _l in auto._opciones(otras[1:])], [archivar])


OWNER = "d12-dueno-cambios@example.com"


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestCambiosDelDueno(IntegrationTestCase):
	"""The owner's writes through doco's change pipeline (where it is installed), the Webhook sheet and the Aprobaciones designer."""

	def setUp(self):
		frappe.set_user("Administrator")
		if not frappe.db.exists("User", OWNER):
			frappe.get_doc(
				{
					"doctype": "User",
					"email": OWNER,
					"first_name": "Dueña",
					"last_name": "Cambios",
					"send_welcome_email": 0,
					"user_type": "System User",
				}
			).insert(ignore_permissions=True)
		frappe.get_doc("User", OWNER).add_roles("System Manager")
		frappe.set_user(OWNER)

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()

	def _aviso(self):
		return {
			"doctype": "Note",
			"evento": "New",
			"destinatarios": {"roles": ["System Manager"]},
			"canal": "System Notification",
			"asunto": "D12 cambios [title]",
			"mensaje": "Nota: [title]",
		}

	def test_an_owners_aviso_is_a_change_with_undo_and_edits_back_in_words(self):
		from crm.api import cambios

		row = auto.crear_aviso(self._aviso())
		if cambios.disponible():
			line = frappe.get_all(
				"Cambio de Sistema Linea",
				filters={"objetivo_doctype": "Notification", "objetivo_nombre": row["name"]},
				fields=["parent", "estado"],
			)
			self.assertTrue(line and line[0].estado == "Aplicada", line)
		datos = auto.aviso(row["name"])["datos"]
		self.assertTrue(datos["asunto"].startswith("D12 cambios ["), datos)
		auto.editar_aviso(row["name"], {**self._aviso(), "asunto": "D12 cambiado [title]"})
		self.assertIn("D12 cambiado", frappe.db.get_value("Notification", row["name"], "subject"))
		auto.borrar_aviso(row["name"])
		self.assertFalse(frappe.db.exists("Notification", row["name"]))

	def test_a_webhook_sends_picked_fields_to_a_fixed_https_address(self):
		values = auto.webhook_valores(
			{
				"doctype": "Note",
				"evento": "after_insert",
				"url": "https://hooks.example.com/notas",
				"campos": ["title"],
			}
		)
		self.assertEqual(values["request_structure"], "Form URL-Encoded")
		self.assertFalse(values["is_dynamic_url"])
		self.assertIsNone(values["webhook_json"])
		self.assertEqual(values["webhook_data"], [{"fieldname": "title", "key": "title"}])
		for bad in (
			{"url": "http://hooks.example.com/x"},
			{"url": "https://user@hooks.example.com/x"},
			{"campos": []},
			{"campos": ["no_such_field"]},
			{"evento": "on_submit"},  # a Note is never confirmed
		):
			datos = {
				"doctype": "Note",
				"evento": "after_insert",
				"url": "https://hooks.example.com/x",
				"campos": ["title"],
				**bad,
			}
			with self.subTest(bad=bad), self.assertRaises(frappe.ValidationError):
				auto.webhook_valores(datos)
		preview = auto.probar_webhook(
			{
				"doctype": "Note",
				"evento": "after_insert",
				"url": "https://hooks.example.com/x",
				"campos": ["title"],
			}
		)
		self.assertIn("registro", preview)

	def test_the_approval_designer_builds_a_workflow_from_pickers(self):
		datos = {
			"doctype": "Note",
			"nombre": "D12 aprobación de notas",
			"estados": [
				{"nombre": "D12 Por revisar", "documento": "borrador", "edita": "System Manager"},
				{"nombre": "D12 Revisada", "documento": "borrador", "edita": "System Manager"},
			],
			"transiciones": [
				{
					"de": "D12 Por revisar",
					"accion": "D12 Revisar",
					"a": "D12 Revisada",
					"rol": "System Manager",
					"condicion": {"campo": "public", "valor": "1"},
				}
			],
		}
		values, new_states, new_actions = auto.aprobacion_valores(datos)
		self.assertEqual(values["transitions"][0]["condition"], "doc.public == 1")
		self.assertEqual(set(new_states), {"D12 Por revisar", "D12 Revisada"})
		self.assertEqual(new_actions, ["D12 Revisar"])
		preview = auto.probar_aprobacion(datos)
		self.assertTrue(preview["por_rol"])
		for bad in (
			{"estados": datos["estados"][:1]},
			{"transiciones": [{"de": "Nada", "accion": "X", "a": "D12 Revisada", "rol": "System Manager"}]},
			{"estados": [{**datos["estados"][0], "documento": "confirmado"}, datos["estados"][1]]},
			{"transiciones": [{**datos["transiciones"][0], "rol": "Guest"}]},
		):
			with self.subTest(bad=bad), self.assertRaises(frappe.ValidationError):
				auto.aprobacion_valores({**datos, **bad})

	def test_a_webhook_saved_without_the_pipeline_gets_a_name(self):
		frappe.set_user("Administrator")
		row = auto.guardar_webhook(
			{
				"doctype": "Note",
				"evento": "after_insert",
				"url": "https://hooks.example.com/notas",
				"campos": ["title"],
			}
		)
		self.assertTrue(row["name"].endswith("hooks.example.com"), row["name"])
		self.assertEqual(row["destino"], "hooks.example.com")

	def test_the_code_tab_lists_doco_code_steps_owner_only_and_says_when_they_are_off(self):
		try:
			from doco.docoutils.cambios import codigo_pantalla
		except ImportError:
			self.skipTest("doco's code steps are not installed here")
		from doco.docoutils.cambios.constantes import SETTINGS
		from doco.docoutils.singles import set_single_value

		from crm.api import scripts

		set_single_value(SETTINGS, "codigo_pasos", 0)
		page = scripts.lista("codigo")
		self.assertEqual(page["tipo"], "codigo")
		self.assertFalse(page["puede_crear"])
		self.assertIn("apagados", page["nota"])
		frappe.set_user("Administrator")
		with self.assertRaises(frappe.PermissionError):
			scripts.lista("codigo")


def _row(i, subject, sender=None, kind="Communication", received=True, seen=0):
	return {
		"name": f"c{i}",
		"subject": subject,
		"sender": sender,
		"communication_type": kind,
		"sent_or_received": "Received" if received else "Sent",
		"seen": seen,
		# newest first, as the queue reads them
		"communication_date": f"2026-10-18 12:{59 - (i % 60):02d}:00",
	}


@skipIf(not HAS_FRAPPE, "Frappe is not installed")
class TestCorreoPuro(TestCase):
	"""No database: the rules the queue and the compose sheet are made of."""

	def test_money_reads_as_es_mx(self):
		self.assertEqual(correo.dinero(420, "$"), "$420.00")
		self.assertEqual(correo.dinero(1250.5, "$"), "$1,250.50")
		self.assertEqual(correo.dinero(10, "USD"), "USD 10.00")
		self.assertEqual(correo.dinero(10), "10.00")

	def test_alerts_fold_into_one_system_row_and_people_stay_rows(self):
		rows = [_row(i, f"⚠️ Saldo TAECEL bajo en {1 + i % 3} bolsa(s)", received=False) for i in range(424)]
		rows += [
			_row(500 + i, f"MAT-MR-2026-0000{i} has been received", "compras@tienda.mx", "Automated Message")
			for i in range(3)
		]
		rows += [_row(600, "¿Me mandas la factura?", "Ana López <ana@cliente.mx>")]
		rows += [_row(601, "Cotización de mesas", "beto@cliente.mx")]
		categorias, filas = correo.agrupar(rows)
		self.assertEqual([c["clave"] for c in categorias], ["sistema"])
		self.assertEqual(len(categorias[0]["filas"]), 427)
		self.assertEqual([r["name"] for r in filas], ["c600", "c601"])

	def test_a_subject_repeated_three_times_by_others_becomes_its_own_category(self):
		rows = [_row(i, f"Tu pedido PED-2026-00{i} está listo", "ventas@proveedor.mx") for i in range(4)]
		rows += [
			_row(10 + i, f"Factura ACC-SINV-2026-000{i} de Grupo Doco", "yo@tienda.mx", received=False)
			for i in range(5)
		]
		rows += [_row(20, "Hola", "ana@cliente.mx")]
		categorias, filas = correo.agrupar(rows, propios={"yo@tienda.mx"})
		self.assertEqual(len(categorias), 1)
		self.assertTrue(categorias[0]["clave"].startswith("asunto:"))
		self.assertEqual(len(categorias[0]["filas"]), 4)
		# What the worker wrote is never folded away, however alike.
		self.assertEqual(len([r for r in filas if r["sender"] == "yo@tienda.mx"]), 5)
		opened = correo.en_categoria(rows, categorias[0]["clave"], propios={"yo@tienda.mx"})
		self.assertEqual([r["name"] for r in opened], ["c0", "c1", "c2", "c3"])
		# Two alike are a conversation, not noise.
		self.assertEqual(correo.agrupar(rows[:2])[0], [])

	def test_subject_families_and_noise_senders(self):
		self.assertEqual(
			correo.clave_asunto("⚠️ Saldo TAECEL bajo en 2 bolsa(s)"),
			correo.clave_asunto("Re: ⚠️ Saldo TAECEL bajo en 3 bolsa(s)"),
		)
		self.assertEqual(
			correo.clave_asunto("Factura ACC-SINV-2026-00012"),
			correo.clave_asunto("Factura ACC-SINV-2026-00013"),
		)
		self.assertNotEqual(correo.clave_asunto("Factura 12"), correo.clave_asunto("Cotización 12"))
		for sender in ("no-reply@docomexico.com", "Avisos <noreply@x.mx>", "mailer-daemon@x.mx", "", None):
			self.assertTrue(correo.es_ruido({"sender": sender}), sender)
		self.assertTrue(correo.es_ruido({"sender": "ana@x.mx", "communication_type": "Automated Message"}))
		self.assertFalse(correo.es_ruido({"sender": "Ana <ana@cliente.mx>"}))
		self.assertFalse(correo.es_ruido({"sender": "noreply@tienda.mx"}, propios={"noreply@tienda.mx"}))

	def test_addresses(self):
		self.assertEqual(
			correo.separar_correos('Ana <Ana@Cliente.mx>, beto@x.mx; ana@cliente.mx\n["no"]'),
			["ana@cliente.mx", "beto@x.mx", '["no"]'],
		)
		self.assertEqual(correo.separar_correos('["a@x.mx", {"email": "b@x.mx"}]'), ["a@x.mx", "b@x.mx"])
		self.assertTrue(correo.correo_valido("ana@cliente.mx"))
		for bad in ("ana", "ana@", "ana@cliente", "a b@x.mx", "Ana <ana@x.mx>"):
			self.assertFalse(correo.correo_valido(bad), bad)

	def test_bodies_never_show_tags_or_template_code(self):
		text = correo.texto_plano(
			"<style>p{color:red}</style><p>Hola&nbsp;Ana</p><p>Va <b>tu</b> factura</p>"
		)
		self.assertEqual(text, "Hola Ana\n\nVa tu factura")
		self.assertEqual(correo.texto_plano("<p>" + "a" * 300 + "</p>", limite=20), "a" * 19 + "…")
		self.assertEqual(correo.sin_jinja("Hola {{ lead_name }}{% if x %}!{% endif %}"), "Hola !")
		html = correo.html_de_texto("Hola <Ana>,\n\nTe mando\nla factura")
		self.assertEqual(html, "<p>Hola &lt;Ana&gt;,</p><p>Te mando<br>la factura</p>")

	def test_an_unstamped_invoice_is_never_mailed_with_a_cfdi_layout(self):
		from types import SimpleNamespace
		from unittest.mock import patch

		formats = [
			{"name": "Factura CFDI 4.0", "default": True},
			{"name": "Ticket CFDI 4.0 (térmico)", "default": False},
			{"name": "Standard", "default": False},
		]

		def invoice(uuid):
			meta = SimpleNamespace(has_field=lambda field: field == "mx_uuid")
			return SimpleNamespace(meta=meta, get=lambda field: uuid if field == "mx_uuid" else None)

		with (
			patch.object(frappe, "has_permission", return_value=True),
			patch.object(
				correo.documentos, "print_formats", side_effect=lambda dt: [dict(f) for f in formats]
			),
			patch.object(
				frappe, "get_all", return_value=["Factura CFDI 4.0", "Ticket CFDI 4.0 (térmico)"]
			) as fiscal,
		):
			unstamped = correo._formatos("Sales Invoice", invoice(None))
			stamped = correo._formatos("Sales Invoice", invoice("6F1C2A3B-0000-4000-8000-000000000001"))
			bare = correo._formatos("Sales Invoice")
		self.assertEqual([f["name"] for f in unstamped], ["Standard"])
		self.assertEqual(fiscal.call_args.kwargs["filters"]["module"], correo.FISCAL_MODULE)
		self.assertEqual(len(stamped), 3)
		self.assertEqual(len(bare), 3)

	def test_template_fit_reads_the_fields_it_needs(self):
		self.assertEqual(
			correo.variables(
				"{{ doc.customer_name }} {{ grand_total | round(2) }} {% for i in items %}{{ i.qty }}{% endfor %} {{ _('Hola') }}"
			),
			{"customer_name", "grand_total", "items"},
		)
		fields = {"customer_name", "grand_total", "items"}
		self.assertTrue(correo.encaja("Hola {{ customer_name }} ({{ name }})", fields))
		self.assertFalse(correo.encaja("Hola {{ lead_name }}", fields))
		# The picker: no English previews, no templates made for other documents.
		self.assertTrue(
			correo.plantilla_visible(
				"Factura ACC-SINV-1 de Grupo Doco",
				"Hola Ana, te mando tu factura.",
				"{{ customer_name }}",
				fields,
			)
		)
		self.assertFalse(
			correo.plantilla_visible(
				"Interview Feedback Reminder", "Please submit your feedback for the interview.", "", fields
			)
		)
		self.assertFalse(
			correo.plantilla_visible(
				"Aviso de permiso", "Hola, tu permiso quedó listo.", "{{ leave_type }}", fields
			)
		)
		self.assertTrue(
			correo.plantilla_visible(
				"Aviso de permiso", "Hola, tu permiso quedó listo.", "{{ leave_type }}", fields, 3
			)
		)
		self.assertEqual(correo.articulo("factura"), "la")
		self.assertEqual(correo.articulo("pedido"), "el")
		self.assertEqual(correo.articulo("orden de compra"), "la")
		self.assertEqual(correo.articulo("solicitud de material"), "la")


ROLE_CORREO = "Correo D12 Lectora"

TEMPLATE = "D12 prueba nota"


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestCorreoAcceso(IntegrationTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		frappe.flags.mute_emails = True  # never sends: queued only
		if not frappe.db.exists("Role", ROLE_CORREO):
			frappe.get_doc({"doctype": "Role", "role_name": ROLE_CORREO, "desk_access": 1}).insert(
				ignore_permissions=True
			)
		self.email = "correo-d12-lectora@example.com"
		if not frappe.db.exists("User", self.email):
			frappe.get_doc(
				{
					"doctype": "User",
					"email": self.email,
					"first_name": "Lectora",
					"last_name": "Correo",
					"send_welcome_email": 0,
					"user_type": "System User",
				}
			).insert(ignore_permissions=True)
		user = frappe.get_doc("User", self.email)
		user.set("roles", [{"role": ROLE_CORREO}])
		user.set("block_modules", [])
		user.save(ignore_permissions=True)
		from frappe.permissions import add_permission

		add_permission("Note", ROLE_CORREO, 0)  # read only: no «email» right
		frappe.clear_cache(doctype="Note")
		self.note = frappe.get_doc({"doctype": "Note", "title": "Pedido especial D12", "public": 1}).insert()
		if not frappe.db.exists("Email Template", TEMPLATE):
			frappe.get_doc(
				{
					"doctype": "Email Template",
					"name": TEMPLATE,
					"subject": "Nota {{ title }}",
					"response": "<p>Hola, va la nota {{ doc.title }}.</p>",
				}
			).insert(ignore_permissions=True)

	def tearDown(self):
		frappe.set_user("Administrator")

	def test_a_reader_without_email_right_is_refused_with_a_reason(self):
		frappe.set_user(self.email)
		draft = correo.borrador("Note", self.note.name)
		self.assertFalse(draft["puede_enviar"])
		self.assertTrue(draft["motivo"])
		with self.assertRaises(frappe.PermissionError):
			correo.enviar("Note", self.note.name, ["d12-prueba@example.com"], "Hola", "Texto", adjuntar_pdf=0)

	def test_a_template_is_filled_with_the_record(self):
		draft = correo.borrador("Note", self.note.name, plantilla=TEMPLATE)
		self.assertEqual(draft["asunto"], "Nota Pedido especial D12")
		self.assertIn("va la nota Pedido especial D12", draft["cuerpo"])
		self.assertNotIn("{{", draft["asunto"] + draft["cuerpo"])
		listed = next(p for p in draft["plantillas"] if p["name"] == TEMPLATE)
		self.assertNotIn("{{", listed["vista"])
		# the list carries the filled template: a pick fills the sheet with no read
		self.assertEqual((listed["asunto"], listed["cuerpo"]), (draft["asunto"], draft["cuerpo"]))
		self.assertTrue(listed["encaja"])
		self.assertTrue(draft["puede_enviar"])

	def test_sending_twice_with_one_request_id_sends_once_and_shows_in_thread_and_queue(self):
		args = {
			"doctype": "Note",
			"name": self.note.name,
			"para": '["d12-prueba@example.com"]',
			"asunto": "Nota D12",
			"cuerpo": "Hola,\n\nva la nota.",
			"adjuntar_pdf": 0,
			"request_id": f"d12-{self.note.name}",
		}
		first = correo.enviar(**args)
		second = correo.enviar(**args)
		self.assertEqual(first["comunicacion"], second["comunicacion"])
		self.assertEqual(
			frappe.db.count("Communication", {"reference_doctype": "Note", "reference_name": self.note.name}),
			1,
		)
		self.assertEqual(first["para"], ["d12-prueba@example.com"])
		thread = correo.hilo("Note", self.note.name)["correos"]
		self.assertEqual([c["name"] for c in thread], [first["comunicacion"]])
		self.assertEqual(thread[0]["direccion"], "enviado")
		self.assertNotIn("<", thread[0]["snippet"])
		queue = correo.bandeja(vista="enviados", buscar="Nota D12")
		row = next(r for r in queue["filas"] if r["name"] == first["comunicacion"])
		self.assertEqual(row["documento"]["titulo"], "Pedido especial D12")
		message = correo.mensaje(first["comunicacion"])
		self.assertEqual(message["documento"]["titulo"], "Pedido especial D12")
		self.assertNotIn("<script", message["html"])

	def test_the_attached_pdf_prints_in_the_shops_language(self):
		from frappe.core.doctype.communication import email

		sent = {"name": None, "emails_not_sent_to": ""}
		for country, language, expected in (("United States", "en", "en-US"), ("Colombia", "es", "es-CO")):
			with self.subTest(country=country), shop_in(country, language):
				with patch.object(email, "make", return_value=sent) as make:
					correo.enviar(
						"Note", self.note.name, ["d12-prueba@example.com"], "Hola", "Texto", adjuntar_pdf=0
					)
				self.assertEqual(make.call_args.kwargs["print_language"], expected)

	def test_bad_recipients_and_empty_messages_are_refused(self):
		with self.assertRaises(frappe.ValidationError):
			correo.enviar("Note", self.note.name, "no-es-correo", "Hola", "Texto", adjuntar_pdf=0)
		with self.assertRaises(frappe.ValidationError):
			correo.enviar("Note", self.note.name, "d12-prueba@example.com", "", "Texto", adjuntar_pdf=0)


ROLE_IMPRESION = "Impresion Test Reader"

SELLER = "impresion-vendedora@example.com"

FORMAT = "D12 prueba nota"


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestImpresionPure(TestCase):
	def test_kinds_follow_how_printview_renders(self):
		self.assertEqual(impresion.kind_of("Standard"), "standard")
		self.assertEqual(impresion.kind_of(None), "standard")
		self.assertEqual(impresion.kind_of(frappe._dict(print_designer=1, custom_format=1)), "pd")
		self.assertEqual(impresion.kind_of(frappe._dict(print_format_type="JS", custom_format=1)), "js")
		self.assertEqual(impresion.kind_of(frappe._dict(raw_printing=1)), "raw")
		self.assertEqual(impresion.kind_of(frappe._dict(custom_format=1)), "jinja")
		self.assertEqual(impresion.kind_of(frappe._dict(standard="Yes")), "jinja")
		self.assertEqual(impresion.kind_of(frappe._dict(format_data="[]", standard="No")), "builder")
		self.assertEqual(impresion.kind_of(frappe._dict(print_format_builder_beta=1)), "builder")

	def test_untranslated_english_field_labels_stay_out_of_campos(self):
		lang = getattr(frappe.local, "lang", None)
		frappe.local.lang = "es"
		try:
			self.assertIsNone(impresion.etiqueta_campo("Stamp generation of the D12 test", "mx_d12_stamp"))
			self.assertIsNone(impresion.etiqueta_campo("Original CFDI document for D12"))
			self.assertEqual(impresion.etiqueta_campo("Nombre del cliente"), "Nombre del cliente")
			self.assertEqual(impresion.etiqueta_campo("", "consolidado"), "consolidado")
		finally:
			frappe.local.lang = lang

	def test_a_print_designer_format_without_its_design_is_broken(self):
		self.assertTrue(impresion.is_broken(frappe._dict(print_designer=1, print_designer_body="[]")))
		self.assertFalse(
			impresion.is_broken(
				frappe._dict(print_designer=1, print_designer_body="[]", print_designer_settings="{}")
			)
		)
		self.assertFalse(impresion.is_broken(frappe._dict(custom_format=1)))

	def test_version_summary_in_words(self):
		data = {"changed": [["html", "<p>a</p>", "<p>a</p>\n<p>b</p>"], ["css", "", ".x{}"]]}
		summary = impresion.version_summary(frappe.as_json(data))
		self.assertIn("+1", summary)
		self.assertIn("los estilos", summary)
		self.assertTrue(impresion.version_summary("not json"))

	def test_jinja_errors_carry_the_line_never_a_traceback(self):
		from jinja2 import TemplateSyntaxError

		try:
			frappe.get_jenv().from_string("<p>\n{% if doc.x %}\nhola")
		except TemplateSyntaxError as exc:
			error = impresion.jinja_error(exc)
		# Jinja points at the block left open (line 2) or the end (line 3), by version.
		self.assertIn(error["line"], (2, 3))
		self.assertIn(str(error["line"]), error["message"])
		self.assertNotIn("Traceback", error["message"])


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestImpresion(IntegrationTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		if not frappe.db.exists("Role", ROLE_IMPRESION):
			frappe.get_doc({"doctype": "Role", "role_name": ROLE_IMPRESION, "desk_access": 1}).insert(
				ignore_permissions=True
			)
		if not frappe.db.exists("User", SELLER):
			frappe.get_doc(
				{
					"doctype": "User",
					"email": SELLER,
					"first_name": "Vendedora",
					"last_name": "Impresión",
					"send_welcome_email": 0,
					"user_type": "System User",
				}
			).insert(ignore_permissions=True)
		user = frappe.get_doc("User", SELLER)
		user.set("roles", [])
		user.append("roles", {"role": ROLE_IMPRESION})
		user.save(ignore_permissions=True)
		self.note = frappe.get_doc({"doctype": "Note", "title": "Nota D12 impresión", "public": 1}).insert()
		self._drop_formats()
		self.pf = frappe.get_doc(
			{
				"doctype": "Print Format",
				"name": FORMAT,
				"doc_type": "Note",
				"standard": "No",
				"custom_format": 1,
				"print_format_type": "Jinja",
				"html": "<h1>{{ doc.title }}</h1>",
			}
		).insert()

	def tearDown(self):
		frappe.set_user("Administrator")
		self._drop_formats()
		frappe.db.delete("Property Setter", {"doc_type": "Note", "property": "default_print_format"})
		frappe.clear_cache(doctype="Note")

	def _drop_formats(self):
		for name in frappe.get_all("Print Format", filters={"name": ["like", "D12 prueba%"]}, pluck="name"):
			frappe.db.set_value("Print Format", name, "standard", "No")
			frappe.delete_doc("Print Format", name, force=True, ignore_permissions=True)

	def test_owner_endpoints_refuse_a_non_manager_in_spanish(self):
		frappe.set_user(SELLER)
		calls = (
			lambda: impresion.formatos(),
			lambda: impresion.formato(FORMAT),
			lambda: impresion.predeterminar("Note", FORMAT),
			lambda: impresion.probar("Note", self.note.name, "<p>{{ doc.title }}</p>"),
			lambda: impresion.guardar(FORMAT, "<p>x</p>"),
			lambda: impresion.duplicar(FORMAT, "D12 prueba copia"),
			lambda: impresion.versiones(FORMAT),
			lambda: impresion.pedir("Note", self.note.name, "Más grande el título"),
			lambda: impresion.como_va("x"),
			lambda: impresion.guardar_como("Note", "D12 prueba copia", "<p>x</p>", siempre=1),
		)
		for call in calls:
			with self.assertRaises(frappe.PermissionError):
				call()
		frappe.set_user("Administrator")
		self.assertEqual(frappe.db.get_value("Print Format", FORMAT, "html"), "<h1>{{ doc.title }}</h1>")
		self.assertFalse(frappe.db.exists("Print Format", "D12 prueba copia"))

	def test_a_page_seen_on_screen_is_kept_as_the_shops_own(self):
		html = "<h2>{{ doc.title }}</h2>"
		out = impresion.guardar_como("Note", " D12 prueba copia ", html, "h2 { margin: 0 }", siempre=1)
		self.assertEqual(out["name"], "D12 prueba copia")
		pf = frappe.get_doc("Print Format", out["name"])
		self.assertEqual(
			(pf.html, pf.css, pf.standard, pf.doc_type), (html, "h2 { margin: 0 }", "No", "Note")
		)
		self.assertEqual(impresion._default_of("Note"), out["name"])
		self.assertIn("<h2>Nota D12", impresion.vista_previa("Note", self.note.name)["html"])
		with self.assertRaises(frappe.DuplicateEntryError):
			impresion.guardar_como("Note", out["name"], html)
		with self.assertRaises(frappe.ValidationError):
			impresion.guardar_como("Note", "D12 prueba rota", "{% if %}")
		self.assertFalse(frappe.db.exists("Print Format", "D12 prueba rota"))

	def test_only_the_owner_is_offered_to_ask_and_only_where_a_model_answers(self):
		hojas = frappe._dict(disponible=lambda: True)
		pide = lambda: impresion.vista_previa("Note", self.note.name, FORMAT)["pide"]  # noqa: E731
		with patch.object(impresion, "_hojas", return_value=hojas):
			self.assertTrue(pide())
			hojas.disponible = lambda: False
			self.assertFalse(pide())
		with patch.object(impresion, "_hojas", return_value=None):
			self.assertFalse(pide())
		hojas.disponible = lambda: True
		frappe.set_user(SELLER)
		with patch.object(impresion, "_hojas", return_value=hojas):
			self.assertFalse(impresion._puede_pedir())

	def test_formatos_groups_by_document_type_with_the_default(self):
		groups = impresion.formatos("Note")["groups"]
		self.assertEqual([g["doctype"] for g in groups], ["Note"])
		names = {f["name"]: f for f in groups[0]["formats"]}
		self.assertEqual(names[FORMAT]["kind"], "jinja")
		self.assertTrue(names[FORMAT]["editable"])
		self.assertTrue(names["Standard"]["default"])
		impresion.predeterminar("Note", FORMAT)
		self.assertEqual(frappe.get_meta("Note").default_print_format, FORMAT)
		formats = impresion.formatos("Note")["groups"][0]["formats"]
		self.assertEqual(formats[0]["name"], FORMAT)
		self.assertTrue(formats[0]["default"])

	def test_probar_renders_the_record_without_raw_jinja(self):
		out = impresion.probar(
			"Note", self.note.name, "<h1>{{ doc.title }}</h1>\n<p>{{ frappe.utils.cstr(doc.name) }}</p>"
		)
		self.assertIsNone(out["error"])
		self.assertIn("Nota D12 impresión", out["html"])
		self.assertNotIn("{{", out["html"])
		self.assertTrue(out["style"])
		# Nothing was saved.
		self.assertEqual(frappe.db.get_value("Print Format", FORMAT, "html"), "<h1>{{ doc.title }}</h1>")
		self.assertFalse(frappe.db.exists("Print Format", impresion.PROBE))

	def test_probar_maps_jinja_errors_to_a_line(self):
		out = impresion.probar("Note", self.note.name, "<p>\n\n{{ doc.nada.otra }}</p>")
		self.assertIsNone(out["html"])
		self.assertEqual(out["error"]["line"], 3)
		self.assertIn("nada", out["error"]["message"])
		out = impresion.probar("Note", self.note.name, "<p>{% if doc.title %}hola")
		self.assertEqual(out["error"]["line"], 1)
		self.assertNotIn("Traceback", out["error"]["message"])

	def test_vista_previa_returns_html_and_a_spanish_pdf_link(self):
		with shop_in("Mexico", "en"):
			out = impresion.vista_previa("Note", self.note.name, FORMAT, membrete=0)
		self.assertIsNone(out["error"])
		self.assertIn("Nota D12 impresión", out["html"])
		self.assertIn("language=es-MX", out["pdf_url"])
		self.assertIn("no_letterhead=1", out["pdf_url"])
		with self.assertRaises(frappe.DoesNotExistError):
			impresion.vista_previa("Note", self.note.name, "D12 prueba que no existe")

	def test_the_print_language_is_the_shops_country_not_mexico(self):
		for country, language, expected in (
			("Colombia", "es", "es-CO"),
			("Ecuador", "en", "es-EC"),
			("United States", "es", "en-US"),
			("Mexico", "en", "es-MX"),
		):
			with self.subTest(country=country), shop_in(country, language):
				out = impresion.vista_previa("Note", self.note.name, FORMAT, membrete=0)
				self.assertIn(f"language={expected}&", out["pdf_url"])

	def test_the_formats_own_language_then_the_callers_win_over_the_sites(self):
		frappe.db.set_value("Print Format", FORMAT, "default_print_language", "en-GB")
		frappe.clear_document_cache("Print Format", FORMAT)
		with shop_in("Colombia", "es"):
			self.assertIn(
				"language=en-GB&", impresion.vista_previa("Note", self.note.name, FORMAT)["pdf_url"]
			)
			self.assertIn(
				"language=es-CO&",
				impresion.vista_previa("Note", self.note.name, FORMAT, idioma="es")["pdf_url"],
			)

	def test_a_failing_format_comes_back_as_damaged_with_a_short_detail(self):
		frappe.db.set_value("Print Format", FORMAT, "html", "<p>{{ doc.nada.otra }}</p>")
		frappe.clear_document_cache("Print Format", FORMAT)
		out = impresion.vista_previa("Note", self.note.name, FORMAT)
		self.assertIsNone(out["html"])
		self.assertIn("dañado", out["error"]["message"])
		self.assertIn("nada", out["error"]["detalle"])
		self.assertNotIn("Traceback", out["error"]["detalle"])

	def test_standard_formats_are_read_only_and_duplicate_as_custom(self):
		frappe.db.set_value("Print Format", FORMAT, "standard", "Yes")
		with self.assertRaises(frappe.ValidationError):
			impresion.guardar(FORMAT, "<p>{{ doc.title }}</p>")
		self.assertFalse(impresion.formato(FORMAT)["editable"])
		copy = impresion.duplicar(FORMAT, "D12 prueba copia")
		self.assertEqual(copy["kind"], "jinja")
		new = frappe.get_doc("Print Format", "D12 prueba copia")
		self.assertEqual(new.standard, "No")
		self.assertIn("doc.title", new.html)
		with self.assertRaises(frappe.DuplicateEntryError):
			impresion.duplicar(FORMAT, "D12 prueba copia")

	def test_guardar_saves_checks_syntax_and_keeps_versions(self):
		with self.assertRaises(frappe.ValidationError):
			impresion.guardar(FORMAT, "<p>{% if doc.title %}")
		saved = impresion.guardar(FORMAT, "<h2>{{ doc.title }}</h2>", ".x { color: red }")
		self.assertEqual(frappe.db.get_value("Print Format", FORMAT, "html"), "<h2>{{ doc.title }}</h2>")
		with self.assertRaises(frappe.TimestampMismatchError):
			impresion.guardar(FORMAT, "<h3>x</h3>", modified="2000-01-01 00:00:00")
		self.assertTrue(saved["modified"])
		versions = impresion.versiones(FORMAT)
		self.assertTrue(versions)
		self.assertIn("código", versions[0]["summary"])

	def test_formato_lists_fields_and_a_sample(self):
		data = impresion.formato(FORMAT)
		self.assertEqual(data["doc_type"], "Note")
		self.assertIn("{{ doc.title }}", data["html"])
		self.assertIn("title", [f["fieldname"] for f in data["fields"]])
		self.assertIsNone(data["designer_url"])
		self.assertTrue(data["sample"]["name"])


ROLE_MASIVO = "D12 Masivo Test"

EMAIL_MASIVO = "d12-masivo@example.com"


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestMasivo(IntegrationTestCase):
	"""Notes stand in for any document: System Manager writes all, a desk user only their own."""

	def setUp(self):
		frappe.set_user("Administrator")
		if not frappe.db.exists("Role", ROLE_MASIVO):
			frappe.get_doc({"doctype": "Role", "role_name": ROLE_MASIVO, "desk_access": 1}).insert(
				ignore_permissions=True
			)
		if not frappe.db.exists("User", EMAIL_MASIVO):
			frappe.get_doc(
				{
					"doctype": "User",
					"email": EMAIL_MASIVO,
					"first_name": "Beto",
					"last_name": "Masivo",
					"send_welcome_email": 0,
					"user_type": "System User",
					"roles": [{"role": ROLE_MASIVO}],
				}
			).insert(ignore_permissions=True)

	def tearDown(self):
		frappe.set_user("Administrator")

	def _note(self, title):
		return frappe.get_doc({"doctype": "Note", "title": title}).insert().name

	def test_options_follow_the_role(self):
		answer = masivo.opciones("Note")
		keys = [a["clave"] for a in answer["acciones"]]
		for key in ("campo", "asignar", "etiquetar", "imprimir", "exportar"):
			self.assertIn(key, keys)
		campo = next(a for a in answer["acciones"] if a["clave"] == "campo")
		fields = {c["fieldname"]: c for c in campo["campos"]}
		self.assertIn("title", fields)
		self.assertNotIn("content", fields)  # Text Editor: not a simple field
		self.assertNotIn("public", fields)  # a Check outside the list and its filters
		self.assertEqual(answer["max"], masivo.MAX_DOCS)

	def test_change_a_field_and_undo_newest_first(self):
		names = [self._note("D12 prueba uno"), self._note("D12 prueba dos")]
		result = masivo.aplicar("Note", names, "campo", {"campo": "title", "valor": "D12 prueba cambiada"})
		self.assertEqual(result["hechos"], 2)
		self.assertEqual(result["rechazados"], [])
		self.assertTrue(result["deshacer"])
		for name in names:
			self.assertEqual(frappe.db.get_value("Note", name, "title"), "D12 prueba cambiada")
		undone = masivo.deshacer(result["deshacer"])
		self.assertEqual(undone["revertidos"], 2)
		self.assertEqual(undone["fallidos"], [])
		self.assertEqual(frappe.db.get_value("Note", names[0], "title"), "D12 prueba uno")
		self.assertEqual(frappe.db.get_value("Note", names[1], "title"), "D12 prueba dos")
		# a second undo of the same token reverts nothing (the cache token is gone; D9 says
		# «nada que deshacer»)
		if result["deshacer"].startswith(masivo.TOKEN_PREFIX):
			with self.assertRaises(frappe.ValidationError):
				masivo.deshacer(result["deshacer"])
		else:
			self.assertEqual(masivo.deshacer(result["deshacer"])["revertidos"], 0)

	def test_undo_refuses_an_action_that_is_not_a_bulk_edit(self):
		# another door's action (an assistant tool's, with its own owner gate) never undoes here
		acciones = masivo._d9()
		if not acciones:
			self.skipTest("doco's action log is not installed")
		name = self._note("D12 prueba otra puerta")
		token = acciones.registrar(
			"Otra herramienta",
			[
				{
					"doctype": "Note",
					"name": name,
					"undo": {"kind": "delete", "doctype": "Note", "name": name},
				}
			],
			herramienta="editar_campos",
		)
		with self.assertRaises(frappe.ValidationError):
			masivo.deshacer(token)
		self.assertTrue(frappe.db.exists("Note", name))

	def test_an_unchanged_value_is_not_logged(self):
		name = self._note("D12 prueba igual")
		result = masivo.aplicar("Note", [name], "campo", {"campo": "title", "valor": "D12 prueba igual"})
		self.assertEqual(result["hechos"], 0)
		self.assertEqual(result["sin_cambio"], [name])
		self.assertIsNone(result["deshacer"])

	def test_refused_documents_are_reported_in_words(self):
		others = self._note("D12 prueba ajena")
		frappe.set_user(EMAIL_MASIVO)
		mine = self._note("D12 prueba mía")
		result = masivo.aplicar("Note", [others, mine], "campo", {"campo": "title", "valor": "D12 prueba x"})
		self.assertEqual(result["nombres"], [mine])
		self.assertEqual([r["name"] for r in result["rechazados"]], [others])
		refused = result["rechazados"][0]
		# a private Note of someone else: the worker cannot read its title, so the ID stands in
		self.assertEqual(refused["titulo"], others)
		self.assertTrue(refused["motivo"])
		frappe.set_user("Administrator")
		self.assertEqual(frappe.db.get_value("Note", others, "title"), "D12 prueba ajena")

	def test_undo_refuses_a_record_changed_since(self):
		name = self._note("D12 prueba antes")
		result = masivo.aplicar("Note", [name], "campo", {"campo": "title", "valor": "D12 prueba después"})
		doc = frappe.get_doc("Note", name)
		doc.title = "D12 prueba otra mano"
		doc.save()
		undone = masivo.deshacer(result["deshacer"])
		self.assertEqual(undone["revertidos"], 0)
		self.assertEqual([f["name"] for f in undone["fallidos"]], [name])
		self.assertEqual(frappe.db.get_value("Note", name, "title"), "D12 prueba otra mano")

	def test_assign_records_only_new_assignments_and_undo_removes_them(self):
		names = [self._note("D12 prueba asignar"), self._note("D12 prueba asignar 2")]
		result = masivo.aplicar("Note", names, "asignar", {"usuarios": [EMAIL_MASIVO]})
		self.assertEqual(result["hechos"], 2)
		again = masivo.aplicar("Note", names, "asignar", {"usuarios": [EMAIL_MASIVO]})
		self.assertEqual(again["hechos"], 0)
		self.assertEqual(sorted(again["sin_cambio"]), sorted(names))
		masivo.deshacer(result["deshacer"])
		for name in names:
			self.assertFalse(
				frappe.db.exists(
					"ToDo",
					{
						"reference_type": "Note",
						"reference_name": name,
						"allocated_to": EMAIL_MASIVO,
						"status": "Open",
					},
				)
			)

	def test_tags_and_untag(self):
		from frappe.desk.doctype.tag.tag import DocTags

		name = self._note("D12 prueba etiqueta")
		result = masivo.aplicar("Note", [name], "etiquetar", {"etiquetas": ["D12 prueba", "d12 PRUEBA"]})
		self.assertEqual(result["hechos"], 1)
		self.assertIn("D12 prueba", DocTags("Note").get_tags(name))
		self.assertTrue(result["deshacer"])  # Asistente Accion when doco has `untag`, else the cache
		masivo.deshacer(result["deshacer"])
		self.assertNotIn("D12 prueba", DocTags("Note").get_tags(name))

	def test_limits_and_bad_input(self):
		with self.assertRaises(frappe.ValidationError):
			masivo.aplicar(
				"Note", [f"n{i}" for i in range(masivo.MAX_DOCS + 1)], "asignar", {"usuarios": [EMAIL_MASIVO]}
			)
		name = self._note("D12 prueba campo")
		with self.assertRaises(frappe.ValidationError):
			masivo.aplicar("Note", [name], "campo", {"campo": "content", "valor": "x"})
		with self.assertRaises(frappe.ValidationError):
			masivo.aplicar("Note", [name], "borrar", {})
		with self.assertRaises(frappe.ValidationError):
			masivo.aplicar("Note", [name], "asignar", {"usuarios": ["Guest"]})

	def test_a_retry_with_the_same_request_id_does_not_apply_twice(self):
		name = self._note("D12 prueba reintento")
		args = ("Note", [name], "campo", {"campo": "title", "valor": "D12 prueba reintento 2"})
		first = masivo.aplicar(*args, request_id="d12-test-retry-1")
		second = masivo.aplicar(*args, request_id="d12-test-retry-1")
		self.assertEqual(first["deshacer"], second["deshacer"])

	def test_value_coercion(self):
		meta = frappe.get_meta("Note")
		title = meta.get_field("title")
		with self.assertRaises(frappe.ValidationError):
			masivo.valor_campo(title, "  ")
		self.assertEqual(masivo.valor_campo(title, " Hola "), "Hola")

	def test_line_format_matches_d9(self):
		name = self._note("D12 prueba formato")
		lines = masivo._campo(
			"Note",
			name,
			{"df": frappe.get_meta("Note").get_field("title"), "label": "Título", "value": "D12 prueba f2"},
			"D12 prueba formato",
		)
		self.assertEqual(len(lines), 1)
		line = lines[0]
		self.assertEqual(set(line), {"doctype", "name", "label", "receipt", "undo"})
		self.assertEqual(line["undo"]["kind"], "set")
		self.assertEqual(line["undo"]["before"], {"title": "D12 prueba formato"})
		self.assertTrue(line["undo"]["modified"])


EMAIL_SCRIPTS = "d12-scripts-vendedor@example.com"


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestScripts(IntegrationTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		if not frappe.db.exists("User", EMAIL_SCRIPTS):
			frappe.get_doc(
				{
					"doctype": "User",
					"email": EMAIL_SCRIPTS,
					"first_name": "Vendedor",
					"last_name": "Scripts",
					"send_welcome_email": 0,
					"user_type": "System User",
				}
			).insert(ignore_permissions=True)

	def tearDown(self):
		frappe.set_user("Administrator")

	def test_only_the_owner_sees_scripts(self):
		frappe.set_user(EMAIL_SCRIPTS)
		for call in (
			lambda: scripts.lista("cliente"),
			lambda: scripts.lista("campos"),
			lambda: scripts.ver("cliente", "x"),
			lambda: scripts.activar("cliente", "x", 1),
			lambda: scripts.guardar("cliente", "x", "// x"),
			lambda: scripts.crear("cliente", {"doctype": "Note"}),
		):
			with self.assertRaises(frappe.PermissionError):
				call()

	def test_lists_say_what_applies_and_paginate(self):
		answer = scripts.lista("campos", limite=1)
		self.assertIn("total", answer)
		self.assertLessEqual(len(answer["filas"]), 1)
		self.assertEqual(answer["hay_mas"], answer["total"] > 1)
		self.assertFalse(answer["puede_editar"])  # custom fields are shown, never toggled
		server = scripts.lista("servidor")
		self.assertIn("motor_activo", server)
		self.assertEqual(bool(server["nota"]), not server["motor_activo"])

	def test_a_new_client_script_starts_off_and_versions_its_code(self):
		created = scripts.crear("cliente", {"doctype": "Note", "vista": "Form", "nombre": "D12 prueba"})
		name = created["name"]
		self.assertFalse(created["activo"])
		self.assertEqual(created["codigo"], "")
		self.assertIn("Se ejecutará", created["cuando"])
		saved = scripts.guardar("cliente", name, "console.log('D12 prueba')\n")
		self.assertEqual(saved["codigo"], "console.log('D12 prueba')\n")
		self.assertTrue(any("+1" in v["texto"] for v in saved["versiones"]))
		on = scripts.activar("cliente", name, 1)
		self.assertTrue(on["activo"])
		off = scripts.activar("cliente", name, 0)
		self.assertFalse(off["activo"])
		with self.assertRaises(frappe.TimestampMismatchError):
			scripts.guardar("cliente", name, "// otra", modificado="2000-01-01 00:00:00")
		listed = scripts.lista("cliente", buscar="D12 prueba")
		self.assertIn(name, [row["name"] for row in listed["filas"]])

	def test_custom_fields_have_no_switch(self):
		with self.assertRaises(frappe.ValidationError):
			scripts.activar("campos", "x", 0)
		with self.assertRaises(frappe.ValidationError):
			scripts.guardar("campos", "x", "")
		with self.assertRaises(frappe.ValidationError):
			scripts.crear("servidor", {})

	def test_words_for_server_events(self):
		aplica, cuando = scripts.describir(
			"servidor",
			{"script_type": "DocType Event", "reference_doctype": "Note", "doctype_event": "Before Save"},
		)
		self.assertIn("antes de guardar", aplica)
		self.assertIn("va a guardarse", cuando)
		aplica, cuando = scripts.describir(
			"servidor", {"script_type": "Scheduler Event", "event_frequency": "Daily"}
		)
		self.assertIn("cada día", aplica)
		aplica, _c = scripts.describir(
			"servidor", {"script_type": "API", "api_method": "hola", "allow_guest": 1}
		)
		self.assertIn("/api/method/hola", aplica)
		self.assertIn("sin iniciar sesión", aplica)

	def test_version_summary_in_words(self):
		summary = scripts.resumen_version(
			"Client Script", {"changed": [["script", "a\nb", "a\nc\nd"], ["enabled", 0, 1]]}
		)
		self.assertIn("+2", summary["texto"])
		self.assertIn("sí", summary["texto"])
		self.assertTrue(summary["diff"])
