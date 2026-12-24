"""The record of a type without a page of its own: its tables, what a warehouse holds, and stock figures without the cost for who may not see it."""

from types import SimpleNamespace
from unittest import TestCase, skipIf
from unittest.mock import patch

try:
	import frappe
	from frappe.tests import IntegrationTestCase

	from crm.api import costs, documentos, documentos_almacen

	HAS_FRAPPE = True
except ImportError:
	HAS_FRAPPE = False
	IntegrationTestCase = TestCase


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestTablas(IntegrationTestCase):
	def setUp(self):
		self.addCleanup(frappe.db.rollback)
		self.addCleanup(frappe.set_user, "Administrator")

	def holidays(self):
		if not frappe.db.exists("DocType", "Holiday List"):
			self.skipTest("ERPNext is not installed")
		return frappe.get_doc(
			{
				"doctype": "Holiday List",
				"holiday_list_name": "Feriados de prueba",
				"from_date": "2026-01-01",
				"to_date": "2026-12-31",
				"holidays": [
					{"holiday_date": "2026-05-01", "description": "Día del trabajo"},
					{"holiday_date": "2026-12-25", "description": "Navidad"},
					{"holiday_date": "2026-12-27", "description": "Sunday", "weekly_off": 1},
				],
			}
		).insert(ignore_permissions=True)

	def test_a_record_shows_the_rows_of_its_tables(self):
		table = documentos.record("Holiday List", self.holidays().name)["tables"][0]
		self.assertEqual((table["fieldname"], table["count"]), ("holidays", 2))
		names = [col["fieldname"] for col in table["columns"]]
		self.assertIn("holiday_date", names)
		self.assertIn("Navidad", [row["cells"]["description"]["value"] for row in table["rows"]])
		# a column nobody filled in says nothing
		self.assertNotIn("is_half_day", names)

	def test_a_curated_document_draws_its_own(self):
		todo = frappe.get_doc({"doctype": "ToDo", "description": "x"}).insert(ignore_permissions=True)
		self.assertEqual(documentos.record("ToDo", todo.name)["tables"], [])
		with patch.dict(documentos.DISPLAY, {"Holiday List": {"title": ("holiday_list_name",)}}):
			self.assertEqual(documentos.record("Holiday List", self.holidays().name)["tables"], [])

	def test_what_a_program_wrote_for_itself_is_not_data(self):
		self.assertTrue(documentos._is_json("[[1.0, 80.0]]"))
		self.assertTrue(documentos._is_json('{"fecha": "2026-12-06"}'))
		self.assertFalse(documentos._is_json("[Pendiente] revisar"))


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestCosts(TestCase):
	def setUp(self):
		names = patch.object(costs, "_fields", return_value=frozenset({"valuation_rate", "incoming_rate"}))
		names.start()
		self.addCleanup(names.stop)

	def doc(self, doctype="Stock Ledger Entry", **values):
		class Part(SimpleNamespace):
			def set(self, field, value):
				setattr(self, field, value)

			def get(self, field, default=None):
				return getattr(self, field, default)

		meta = SimpleNamespace(get_table_fields=lambda: [SimpleNamespace(fieldname="entries")])
		row = Part(doctype=f"{doctype} Item", qty=1, rate=200, incoming_rate=80)
		own = {"docstatus": 0, "actual_qty": -1, "valuation_rate": 80, "entries": [row], **values}
		return Part(doctype=doctype, meta=meta, **own)

	def test_who_may_not_see_costs_reads_the_pieces_only(self):
		doc = self.doc()
		with patch.object(costs, "hidden", return_value=True):
			costs.strip(doc)
		self.assertEqual((doc.actual_qty, doc.valuation_rate), (-1, None))
		self.assertEqual((doc.entries[0].qty, doc.entries[0].incoming_rate), (1, None))

	def test_everyone_else_keeps_them(self):
		doc = self.doc()
		with patch.object(costs, "hidden", return_value=False):
			costs.strip(doc)
		self.assertEqual((doc.valuation_rate, doc.entries[0].incoming_rate), (80, 80))

	def test_a_sale_keeps_its_price_and_loses_what_it_cost(self):
		doc = self.doc("Sales Invoice", owner=frappe.session.user)
		with patch.object(costs, "hidden", return_value=True):
			costs.strip(doc)
		self.assertEqual((doc.entries[0].rate, doc.entries[0].incoming_rate), (200, None))

	def test_only_their_own_draft_shows_the_cost_they_type(self):
		me = frappe.session.user
		for doctype, values, rate in (
			("BOM", {"owner": me}, 80),
			("Stock Entry", {"owner": me}, 80),
			("Stock Entry", {"owner": "ana@example.com"}, None),
			("Stock Entry", {"owner": me, "docstatus": 1}, None),
			("Stock Entry", {"owner": me, "__islocal": 1}, None),
			("Item", {"owner": me}, None),
		):
			doc = self.doc(doctype, **values)
			with patch.object(costs, "hidden", return_value=True):
				costs.strip(doc)
			self.assertEqual(doc.valuation_rate, rate, (doctype, values))

	def test_a_broken_hook_hides(self):
		with (
			patch.object(frappe, "get_hooks", return_value=["app.missing"]),
			patch.object(frappe, "get_attr", side_effect=ImportError),
		):
			self.assertTrue(costs.hidden("ana@example.com"))


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestAlmacen(IntegrationTestCase):
	def setUp(self):
		if not frappe.db.exists("DocType", "Warehouse"):
			self.skipTest("ERPNext is not installed")
		self.addCleanup(frappe.db.rollback)
		self.addCleanup(frappe.set_user, "Administrator")
		self.bin = frappe.db.get_value(
			"Bin", {"actual_qty": [">", 0]}, ["warehouse", "item_code"], as_dict=True
		)
		if not self.bin:
			self.skipTest("the site has no stock")

	def test_it_counts_what_the_bins_hold(self):
		held = documentos_almacen.contenido(self.bin.warehouse)
		rows = frappe.get_all(
			"Bin", filters={"warehouse": self.bin.warehouse, "actual_qty": ["!=", 0]}, fields=["actual_qty"]
		)
		self.assertEqual(held["products"], len(rows))
		self.assertAlmostEqual(held["pieces"], sum(row.actual_qty for row in rows))
		self.assertIsNotNone(held["value"])

	def test_the_value_is_for_who_may_see_costs(self):
		with patch.object(costs, "hidden", return_value=True):
			self.assertIsNone(documentos_almacen.contenido(self.bin.warehouse)["value"])

	def test_a_guest_reads_nothing(self):
		frappe.set_user("Guest")
		with self.assertRaises(frappe.PermissionError):
			documentos_almacen.contenido(self.bin.warehouse)
