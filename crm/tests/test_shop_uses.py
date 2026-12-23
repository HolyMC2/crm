# ci: shell-apis
"""The boot says what the shop works with, from its records."""

from unittest import TestCase, skipIf
from unittest.mock import patch

try:
	import frappe

	from crm.api import shell, shop_uses

	HAS_FRAPPE = True
except ImportError:  # bench-free run
	HAS_FRAPPE = False


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestShopUses(TestCase):
	def setUp(self):
		frappe.cache.delete_value(shop_uses.USES_KEY)
		self.addCleanup(frappe.cache.delete_value, shop_uses.USES_KEY)

	def test_every_trait_reads_real_doctypes_and_fields(self):
		traits = shop_uses.read()
		self.assertLessEqual(set(traits), set(shop_uses.RECORDS))
		for records in shop_uses.RECORDS.values():
			for doctype, filters in records:
				if frappe.db.table_exists(doctype):
					frappe.db.count(doctype, filters)

	def test_a_trait_is_on_with_its_first_record_and_kept(self):
		found = {"Item": {"has_batch_no"}, "Work Order": {"docstatus"}}

		def has(doctype, filters):
			return next(iter(filters)) in found.get(doctype, ())

		with patch.object(shop_uses, "_has", side_effect=has) as asked:
			self.assertEqual(shop_uses.shop_uses(), ["lots", "makes"])
			calls = asked.call_count
			self.assertEqual(shop_uses.shop_uses(), ["lots", "makes"])
			self.assertEqual(asked.call_count, calls)

	def test_a_site_without_the_erp_has_no_traits(self):
		with patch.object(frappe.db, "table_exists", return_value=False):
			self.assertEqual(shop_uses.read(), [])

	def test_the_boot_carries_them(self):
		previous = frappe.session.user
		self.addCleanup(frappe.set_user, previous)
		frappe.set_user("Administrator")
		with patch.object(shop_uses, "read", return_value=["serials"]):
			self.assertEqual(shell.boot(fresh=1)["uses"], ["serials"])

	def test_a_failure_hides_nothing(self):
		with patch.object(shop_uses, "shop_uses", side_effect=RuntimeError):
			self.assertIsNone(shell._uses())
