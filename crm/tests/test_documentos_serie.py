"""crm.api.documentos_serie: a serial number's life, and what a worker without access reads of it."""

from unittest import TestCase, skipIf
from unittest.mock import patch

try:
	import frappe
	from frappe.tests import IntegrationTestCase

	from crm.api import documentos_serie as serie

	HAS_FRAPPE = True
except ImportError:
	HAS_FRAPPE = False
	IntegrationTestCase = TestCase


def _row(**values):
	return frappe._dict(values)


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestSerieMoves(TestCase):
	"""One document is one event, whatever number of bundles it wrote."""

	BUNDLES = (
		("Purchase Receipt", "PR-1", "Inward", "Bodega - D", "2026-07-30 19:27:26"),
		("Stock Entry", "STE-1", "Outward", "Bodega - D", "2026-08-01 09:00:00"),
		("Stock Entry", "STE-1", "Inward", "Centro - D", "2026-08-01 09:00:00"),
		("Sales Invoice", "SINV-1", "Outward", "Centro - D", "2026-08-04 14:09:36"),
		("Sales Invoice", "SINV-2", "Inward", "Centro - D", "2026-08-06 11:00:00"),
	)

	def moves(self, readable=True):
		bundles = [
			_row(voucher_type=t, voucher_no=n, type_of_transaction=way, warehouse=w, at=at)
			for t, n, way, w, at in self.BUNDLES
		]
		serial = _row(name="3531")
		with (
			patch.object(frappe, "get_all", side_effect=[["B"], bundles]),
			patch.object(frappe, "get_meta", return_value=_row(has_field=lambda name: True)),
			patch.object(frappe, "has_permission", return_value=readable),
			patch.object(serie, "_place", side_effect=lambda w: w and w.split(" - ")[0]),
			patch.object(frappe.db, "get_value", return_value="Ana López"),
		):
			return serie._moves(serial)

	def test_each_document_reads_as_one_event(self):
		events = self.moves()
		self.assertEqual([e["kind"] for e in events], ["compra", "traslado", "venta", "regreso"])
		self.assertEqual((events[1]["origin"], events[1]["warehouse"]), ("Bodega", "Centro"))
		self.assertEqual((events[2]["party"], events[2]["name"]), ("Ana López", "SINV-1"))

	def test_a_document_the_worker_may_not_read_says_only_what_and_when(self):
		for event in self.moves(readable=False):
			self.assertEqual(set(event), {"kind", "at", "doctype", "name"})
			self.assertIsNone(event["name"])


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestSerieVida(IntegrationTestCase):
	def setUp(self):
		if not frappe.db.exists("DocType", "Serial No"):
			self.skipTest("ERPNext is not installed")
		self.addCleanup(frappe.db.rollback)
		self.addCleanup(frappe.set_user, "Administrator")
		# A group the site already sells from: an app may guard its own (Taller's recovered parts).
		group = frappe.db.get_value("Item", {"is_stock_item": 1, "disabled": 0}, "item_group")
		if not group:
			self.skipTest("the site has no stock item")
		item = frappe.get_doc(
			{
				"doctype": "Item",
				"item_code": "VIDA-SERIE-1",
				"item_name": "Teléfono de prueba",
				"item_group": group,
				"stock_uom": "Nos",
				"has_serial_no": 1,
			}
		).insert(ignore_permissions=True, ignore_mandatory=True)
		self.serial = frappe.get_doc(
			{
				"doctype": "Serial No",
				"serial_no": "353150400000001",
				"item_code": item.name,
				"company": frappe.db.get_value("Company", {}, "name"),
			}
		).insert(ignore_permissions=True)

	def test_a_unit_no_document_moved_yet_has_an_empty_life(self):
		self.assertEqual(serie.vida(self.serial.name), {"events": [], "more": False})

	def test_a_claim_is_part_of_the_life(self):
		customer = frappe.db.get_value("Customer", {}, "name")
		if not customer:
			self.skipTest("the site has no customer")
		frappe.get_doc(
			{
				"doctype": "Warranty Claim",
				"customer": customer,
				"serial_no": self.serial.name,
				"item_code": self.serial.item_code,
				"complaint": "No enciende",
				"complaint_date": "2026-09-01",
				"company": self.serial.company,
			}
		).insert(ignore_permissions=True, ignore_mandatory=True)
		event = serie.vida(self.serial.name)["events"][0]
		self.assertEqual(
			(event["kind"], event["doctype"], event["at"][:10]), ("garantia", "Warranty Claim", "2026-09-01")
		)

	def test_someone_without_the_serial_is_refused(self):
		frappe.set_user("Guest")
		with self.assertRaises(frappe.PermissionError):
			serie.vida(self.serial.name)
