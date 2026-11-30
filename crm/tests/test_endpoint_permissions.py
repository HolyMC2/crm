"""Whitelisted methods check the caller's permission on the server, whatever the SPA shows."""

import json

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import add_to_date, nowdate

from crm.api import doc as doc_api
from crm.api import onboarding
from crm.api import settings as settings_api
from crm.fcrm.doctype.crm_deal.crm_deal import create_deal
from crm.fcrm.doctype.crm_products import crm_products
from crm.fcrm.doctype.crm_view_settings import crm_view_settings as views
from crm.fcrm.doctype.erpnext_crm_settings import erpnext_crm_settings as erp
from crm.integrations.exotel import handler as exotel
from crm.lead_syncing.doctype.lead_sync_source import facebook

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


class TestViewSettings(EndpointPermissionCase):
	def view(self, user="", public=0, view_type="list"):
		return (
			frappe.get_doc(
				{
					"doctype": "CRM View Settings",
					"label": "Vista " + frappe.generate_hash(length=6),
					"dt": "CRM Deal",
					"type": view_type,
					"column_field": "status" if view_type == "kanban" else None,
					"user": user,
					"public": public,
				}
			)
			.insert(ignore_permissions=True)
			.name
		)

	def is_default(self, name):
		return frappe.db.get_value("CRM View Settings", name, "is_default")

	def test_a_seller_sets_only_their_own_view_as_default(self):
		own = self.view(user=SALES_USER)
		others = self.view(user=SALES_MANAGER)
		team = self.view(public=1)
		frappe.set_user(SALES_USER)
		views.set_as_default(name=own)
		for name in (others, team):
			with self.assertRaises(frappe.PermissionError):
				views.set_as_default(name=name)
		frappe.set_user("Administrator")
		self.assertEqual(
			[self.is_default(name) for name in (own, others, team)],
			[1, 0, 0],
		)

	def test_a_manager_sets_the_team_view_as_default(self):
		team = self.view(public=1)
		frappe.set_user(SALES_MANAGER)
		views.set_as_default(name=team)
		frappe.set_user("Administrator")
		self.assertEqual(self.is_default(team), 1)

	def kanban_columns(self, name):
		return frappe.db.get_value("CRM View Settings", name, "kanban_columns")

	def test_a_seller_reloads_a_team_board_without_changing_it(self):
		team = self.view(public=1, view_type="kanban")
		before = self.kanban_columns(team)
		frappe.set_user(SALES_USER)
		self.assertTrue(json.loads(views.fetch_and_update_kanban_columns(team)))
		frappe.set_user("Administrator")
		self.assertEqual(self.kanban_columns(team), before)
		frappe.set_user(SALES_MANAGER)
		columns = views.fetch_and_update_kanban_columns(team)
		frappe.set_user("Administrator")
		self.assertEqual(self.kanban_columns(team), columns)

	def test_someone_elses_board_and_a_customer_account_are_refused(self):
		others = self.view(user=SALES_MANAGER, view_type="kanban")
		team = self.view(public=1, view_type="kanban")
		for user, name in ((SALES_USER, others), (CUSTOMER, team)):
			frappe.set_user(user)
			with self.assertRaises(frappe.PermissionError):
				views.fetch_and_update_kanban_columns(name)


class TestCreateDeal(EndpointPermissionCase):
	def test_a_seller_creates_a_deal(self):
		frappe.set_user(SALES_USER)
		name = create_deal(self.deal_fields(SALES_USER))
		frappe.set_user("Administrator")
		self.assertEqual(frappe.db.get_value("CRM Deal", name, "deal_owner"), SALES_USER)

	def test_a_customer_account_cannot_create_deals(self):
		before = frappe.db.count("CRM Deal")
		frappe.set_user(CUSTOMER)
		with self.assertRaises(frappe.PermissionError):
			create_deal(self.deal_fields(SALES_USER))
		frappe.set_user("Administrator")
		self.assertEqual(frappe.db.count("CRM Deal"), before)


class TestFacebookPages(EndpointPermissionCase):
	def setUp(self):
		super().setUp()
		frappe.get_doc(
			{
				"doctype": "Facebook Page",
				"page_name": "Tienda de prueba",
				"id": "9990001",
				"category": "Retail",
				"account_id": "9990000",
			}
		).insert(ignore_permissions=True)

	def test_storing_pages_needs_their_create_permission(self):
		for user in (SALES_USER, CUSTOMER):
			frappe.set_user(user)
			with self.assertRaises(frappe.PermissionError):
				facebook.fetch_and_store_pages_from_facebook("token-de-prueba")

	def test_the_page_list_follows_read_permission(self):
		frappe.set_user(SALES_USER)
		with self.assertRaises(frappe.PermissionError):
			facebook.get_pages_with_forms()
		frappe.set_user(SALES_MANAGER)
		self.assertIn("9990001", [page["id"] for page in facebook.get_pages_with_forms()])


class TestSettingsActions(EndpointPermissionCase):
	def test_a_seller_who_reads_the_settings_cannot_run_their_actions(self):
		frappe.set_user(SALES_USER)
		erpnext = frappe.get_single("ERPNext CRM Settings")
		fcrm = frappe.get_single("FCRM Settings")
		actions = (
			erpnext.run_product_sync,
			erpnext.reset_erpnext_form_script,
			erpnext.get_external_companies,
			fcrm.restore_defaults,
			fcrm.restore_demo_data,
		)
		for action in actions:
			with self.assertRaises(frappe.PermissionError):
				action()


class TestEmailAccountSetup(EndpointPermissionCase):
	def test_only_who_may_create_an_account_tries_its_login(self):
		frappe.set_user(SALES_USER)
		with self.assertRaises(frappe.PermissionError):
			settings_api.create_email_account(
				{"service": "GMail", "email_id": "ventas@example.com", "password": "x"}
			)


class TestProductRate(EndpointPermissionCase):
	def test_product_prices_need_product_read(self):
		frappe.set_user(CUSTOMER)
		with self.assertRaises(frappe.PermissionError):
			crm_products.get_product_rate_details("PERMISOS-NO-EXISTE")
		frappe.set_user(SALES_USER)
		self.assertEqual(crm_products.get_product_rate_details("PERMISOS-NO-EXISTE")["rate"], None)

	def test_a_deal_s_price_list_needs_read_on_the_deal(self):
		other = self.make_deal(SALES_MANAGER)
		frappe.set_user(SALES_USER)
		with self.assertRaises(frappe.PermissionError):
			crm_products.get_product_rate_details("PERMISOS-NO-EXISTE", deal=other)
		self.assertEqual(
			crm_products.get_product_rate_details("PERMISOS-NO-EXISTE", deal="new-crm-deal-1")["rate"], None
		)


class TestExotelCall(EndpointPermissionCase):
	def test_placing_a_call_needs_call_log_create(self):
		frappe.set_user(CUSTOMER)
		with self.assertRaises(frappe.PermissionError):
			exotel.make_a_call("+525500000000", "+525511111111", "+525522222222")


class TestOnboardingRecords(EndpointPermissionCase):
	def test_the_first_deal_is_one_the_seller_may_read(self):
		self.make_deal(SALES_MANAGER)
		own = self.make_deal(SALES_USER)
		frappe.set_user(SALES_USER)
		self.assertEqual(onboarding.get_first_deal(), own)
		frappe.set_user(CUSTOMER)
		self.assertIsNone(onboarding.get_first_lead())
		self.assertIsNone(onboarding.get_first_deal())
