"""Whitelisted methods check the caller's permission on the server, whatever the SPA shows."""

import json

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import add_to_date, nowdate

from crm.api import doc as doc_api
from crm.fcrm.doctype.erpnext_crm_settings import erpnext_crm_settings as erp

SALES_USER = "permisos-vendedor@example.com"
SALES_MANAGER = "permisos-gerente@example.com"
CUSTOMER = "permisos-cliente@example.com"


def make_user(email, role=None):
	if not frappe.db.exists("User", email):
		frappe.get_doc(
			{
				"doctype": "User",
				"email": email,
				"first_name": email.split("@")[0],
				"send_welcome_email": 0,
				"roles": [{"role": role}] if role else [],
			}
		).insert(ignore_permissions=True)
	return email


class EndpointPermissionCase(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		make_user(SALES_USER, "Sales User")
		make_user(SALES_MANAGER, "Sales Manager")
		make_user(CUSTOMER)
		frappe.db.set_single_value("FCRM Settings", "enable_sales_hierarchy", 0)

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		super().tearDown()

	def deal_fields(self, owner):
		status = frappe.db.get_value("CRM Deal Status", {"type": "Open"}, "name") or frappe.db.get_value(
			"CRM Deal Status", {}, "name"
		)
		return {
			"status": status,
			"deal_owner": owner,
			"expected_deal_value": 100,
			"expected_closure_date": add_to_date(nowdate(), days=30),
		}

	def make_deal(self, owner):
		deal = frappe.get_doc({"doctype": "CRM Deal", **self.deal_fields(owner)})
		deal.insert(ignore_permissions=True)
		return deal.name


class TestQuickFilters(EndpointPermissionCase):
	def update(self):
		doc_api.update_quick_filters(json.dumps(["deal_owner"]), json.dumps([]), "CRM Deal")

	def property_setter(self):
		return frappe.db.get_value(
			"Property Setter",
			{"doc_type": "CRM Deal", "field_name": "deal_owner", "property": "in_standard_filter"},
			"value",
		)

	def test_a_sales_user_cannot_change_the_shop_quick_filters(self):
		before = self.property_setter()
		frappe.set_user(SALES_USER)
		with self.assertRaises(frappe.PermissionError):
			self.update()
		frappe.set_user("Administrator")
		self.assertEqual(self.property_setter(), before)

	def test_a_sales_manager_changes_them(self):
		frappe.set_user(SALES_MANAGER)
		self.update()
		frappe.set_user("Administrator")
		self.assertEqual(str(self.property_setter()), "1")


class TestLinkedDocs(EndpointPermissionCase):
	def setUp(self):
		super().setUp()
		self.deal = self.make_deal(SALES_USER)
		self.note = (
			frappe.get_doc(
				{
					"doctype": "FCRM Note",
					"title": "Llamar el lunes",
					"reference_doctype": "CRM Deal",
					"reference_docname": self.deal,
				}
			)
			.insert(ignore_permissions=True)
			.name
		)
		self.notification = (
			frappe.get_doc(
				{
					"doctype": "CRM Notification",
					"type": "Mention",
					"from_user": "Administrator",
					"to_user": SALES_MANAGER,
					"reference_doctype": "CRM Deal",
					"reference_name": self.deal,
				}
			)
			.insert(ignore_permissions=True)
			.name
		)

	def linked(self):
		rows = doc_api.get_linked_docs_of_document("CRM Deal", self.deal)
		return {row["reference_docname"] for row in rows}

	def test_the_seller_sees_only_the_linked_records_they_may_read(self):
		frappe.set_user(SALES_USER)
		linked = self.linked()
		self.assertIn(self.note, linked)
		self.assertNotIn(self.notification, linked)

	def test_someone_who_cannot_read_the_deal_sees_nothing_linked_to_it(self):
		frappe.set_user(CUSTOMER)
		with self.assertRaises(frappe.PermissionError):
			self.linked()


class TestQuotationFromDeal(EndpointPermissionCase):
	def setUp(self):
		super().setUp()
		self.own = self.make_deal(SALES_USER)
		self.other = self.make_deal(SALES_MANAGER)

	def test_quotation_lines_need_read_on_the_deal(self):
		frappe.set_user(SALES_USER)
		self.assertEqual(erp.prefill_quotation_items(self.own), [])
		with self.assertRaises(frappe.PermissionError):
			erp.prefill_quotation_items(self.other)

	def test_the_quotation_and_customer_links_need_read_on_the_deal(self):
		frappe.set_user(SALES_USER)
		for method in (erp.get_quotation_url, erp.get_customer_link):
			with self.assertRaises(frappe.PermissionError):
				method(self.other)
