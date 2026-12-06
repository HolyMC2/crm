"""«Importar» for any other kind of record (crm.api.importar_datos) and «Exportar» on the lists
(crm.api.exportar), over doco's generic import and export: the switch, the review, the import as the
person, its state and «Deshacer»; the export refused without Frappe's «Export» right.

The site tests skip where doco has no generic import (doco.docoutils.importacion.datos)."""

# ci: shell-apis

from unittest import TestCase, skipIf

try:
	import frappe
	from frappe.tests import IntegrationTestCase
	from frappe.utils import random_string

	from crm.api import exportar, importar_datos

	HAS_FRAPPE = True
except ImportError:  # bench-free run
	HAS_FRAPPE = False
	IntegrationTestCase = TestCase

SETTINGS = "Books Assistant Settings"
ANY = "Cualquier tipo permitido"
BASIC = "Solo productos, clientes y proveedores"


def _why_skip():
	if not HAS_FRAPPE:
		return "Frappe integration dependency is not installed"
	if "doco" not in frappe.get_installed_apps():
		return "doco is not installed"
	if importar_datos._doco() is None:
		return "doco on this site has no generic import (doco.docoutils.importacion.datos)"
	return None


SKIP = _why_skip()


@skipIf(bool(SKIP), SKIP or "")
class TestImportarDatos(IntegrationTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		self.before = frappe.db.get_single_value(SETTINGS, "importar_asistente")
		frappe.db.set_single_value(SETTINGS, "importar_asistente", ANY)

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.set_single_value(SETTINGS, "importar_asistente", self.before or BASIC)
		frappe.db.commit()

	def _file(self, text):
		return (
			frappe.get_doc(
				{
					"doctype": "File",
					"file_name": f"{random_string(5)}.csv",
					"is_private": 1,
					"content": text.encode(),
				}
			)
			.insert(ignore_permissions=True)
			.name
		)

	def _ended(self, registro, seconds=60):
		import time

		for _ in range(seconds):
			frappe.db.commit()
			state = importar_datos.estado(registro)
			if state["terminado"]:
				return state
			time.sleep(1)
		return state

	def test_the_switch_closes_the_screen(self):
		frappe.db.set_single_value(SETTINGS, "importar_asistente", BASIC)
		out = importar_datos.tipos()
		self.assertEqual((out["disponible"], out["abierto"]), (True, False))
		self.assertIn("productos", out["motivo"])

	def test_types_leave_out_doco_own_importer_and_closed_kinds(self):
		names = {row["doctype"] for row in importar_datos.tipos()["tipos"]}
		self.assertIn("Brand", names)
		for closed in ("Item", "Customer", "Supplier", "Bank Transaction", "GL Entry"):
			self.assertNotIn(closed, names)

	def test_review_import_state_and_undo(self):
		tag = random_string(6)
		review = importar_datos.revisar("Brand", self._file(f"Brand\nS-{tag}\nT-{tag}\n"))
		self.assertTrue(review["vista"])
		self.assertEqual(review["columnas"][0]["campo"], "brand")
		self.assertEqual(review["importables"], 2)
		self.assertEqual(review["ensayo"]["bien"], 2)
		done = importar_datos.importar(review["vista"])
		frappe.db.commit()
		from doco.docoutils.importacion.datos import aplicar

		# the runtime's worker may take the queued job first: whichever runs it, wait for the end
		aplicar.run_job(done["registro"], done["accion"])
		state = self._ended(done["registro"])
		self.assertTrue(state["terminado"])
		self.assertEqual(state["hechas"], 2)
		self.assertTrue(frappe.db.exists("Brand", f"S-{tag}"))
		self.assertFalse(state["deshaciendo"])
		undone = importar_datos.deshacer(done["registro"])
		self.assertEqual((undone["hechas"], undone["en_curso"]), (1, False))
		self.assertFalse(frappe.db.exists("Brand", f"S-{tag}"))
		self.assertTrue(importar_datos.estado(done["registro"])["deshecha"])

	def test_a_big_undo_is_followed_in_the_background(self):
		from unittest import mock

		from doco.docoutils.importacion.datos import aplicar, deshacer

		tag = random_string(6)
		review = importar_datos.revisar("Brand", self._file(f"Brand\nV-{tag}\nW-{tag}\n"))
		done = importar_datos.importar(review["vista"])
		frappe.db.commit()
		aplicar.run_job(done["registro"], done["accion"])
		self._ended(done["registro"])
		with (
			mock.patch.object(deshacer, "INLINE_MAX", 1),
			mock.patch("frappe.utils.background_jobs.is_job_enqueued", return_value=False),
			mock.patch("frappe.enqueue"),
		):
			undone = importar_datos.deshacer(done["registro"])
		self.assertEqual((undone["hechas"], undone["en_curso"]), (0, True))
		state = importar_datos.estado(done["registro"])
		self.assertTrue(state["deshaciendo"])
		deshacer.run_job(done["registro"], done["accion"], "Administrator")
		state = importar_datos.estado(done["registro"])
		self.assertFalse(state["deshaciendo"])
		self.assertTrue(state["deshecha"])
		self.assertIn("eliminados", state["deshacer_recibo"])
		self.assertFalse(frappe.db.exists("Brand", f"V-{tag}"))

	def test_bank_movements_are_refused_with_where_they_go(self):
		with self.assertRaises(frappe.ValidationError) as refused:
			importar_datos.revisar("Bank Transaction", self._file("Fecha,Monto\n2026-12-01,1\n"))
		self.assertIn("estado de cuenta", str(refused.exception))

	def test_someone_elses_import_is_refused(self):
		review = importar_datos.revisar("Brand", self._file(f"Brand\nU-{random_string(6)}\n"))
		done = importar_datos.importar(review["vista"])
		other = frappe.get_doc(
			{
				"doctype": "User",
				"email": f"importa-otra-{random_string(5).lower()}@example.com",
				"first_name": "Otra",
				"send_welcome_email": 0,
			}
		).insert(ignore_permissions=True)
		frappe.set_user(other.name)
		with self.assertRaises(frappe.PermissionError):
			importar_datos.estado(done["registro"])


@skipIf(bool(SKIP), SKIP or "")
class TestExportarLista(IntegrationTestCase):
	def test_export_needs_the_export_right(self):
		user = frappe.get_doc(
			{
				"doctype": "User",
				"email": f"exporta-{random_string(5).lower()}@example.com",
				"first_name": "Exporta",
				"send_welcome_email": 0,
			}
		)
		user.append("roles", {"role": "Desk User"})
		user.insert(ignore_permissions=True)
		frappe.set_user(user.name)
		try:
			self.assertFalse(exportar.disponible("Sales Invoice")["disponible"])
			with self.assertRaises(frappe.PermissionError):
				exportar.lista("Sales Invoice")
		finally:
			frappe.set_user("Administrator")

	def test_a_list_longer_than_one_file_is_said_before_the_download(self):
		from unittest import mock

		from doco.docoutils.assistant import exportar_tools

		self.assertEqual(exportar.revisar("Brand"), {"excede": False})
		for n in range(3):
			frappe.get_doc({"doctype": "Brand", "brand": f"Marca larga {random_string(6)} {n}"}).insert()
		with mock.patch.object(exportar_tools, "MAX_ROWS", 2):
			out = exportar.revisar("Brand")
		self.assertTrue(out["excede"])
		self.assertIn("acota", out["mensaje"])

	def test_export_writes_the_list(self):
		name = f"Marca exportada {random_string(5)}"
		frappe.get_doc({"doctype": "Brand", "brand": name}).insert()
		exportar.lista("Brand", formato="csv")
		self.assertIn(name, frappe.response["filecontent"].decode("utf-8-sig"))
		self.assertTrue(frappe.response["filename"].endswith(".csv"))
