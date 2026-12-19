"""Own module inventory, native role/module denial, and unavailable metadata."""

import importlib.util
import json
import sys
import types
import unittest
from importlib import import_module
from inspect import unwrap
from pathlib import Path
from types import SimpleNamespace
from typing import get_type_hints
from unittest import TestCase
from unittest.mock import MagicMock, Mock, patch

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import add_to_date, nowdate
from frappe.utils.typing_validations import transform_parameter_types

from crm import api
from crm.api import capabilities, onboarding, session
from crm.api import doc as doc_api
from crm.api import settings as settings_api
from crm.api import user as user_api
from crm.api.activities import get_readable_fields
from crm.api.assignment_rule import (
	duplicate_assignment_rule,
	get_assignment_rule_access,
	get_assignment_rules_list,
)
from crm.fcrm.doctype.crm_call_log.crm_call_log import get_call_log
from crm.fcrm.doctype.crm_deal.api import get_deal_contacts
from crm.fcrm.doctype.crm_deal.crm_deal import create_deal
from crm.fcrm.doctype.crm_products import crm_products
from crm.fcrm.doctype.crm_view_settings import crm_view_settings as views
from crm.fcrm.doctype.erpnext_crm_settings import erpnext_crm_settings as erp
from crm.integrations.exotel import handler as exotel
from crm.lead_syncing.doctype.lead_sync_source import facebook
from crm.permissions import framework
from crm.www.crm_form import _link_field_options


class TestAppPermission(TestCase):
	def setUp(self):
		self.enterContext(patch.object(frappe, "session", frappe._dict(user="seller@example.invalid")))
		self.roles = self.enterContext(patch.object(frappe, "get_roles", return_value=["Sales User"]))
		self.enterContext(patch.object(api, "is_frappe_version", return_value=True))
		self.enterContext(
			patch.object(frappe, "get_installed_apps", return_value=["crm", "broken_other_app"])
		)
		self.inventory = self.enterContext(
			patch.object(frappe, "get_module_list", return_value=["FCRM", "Lead Syncing"])
		)
		self.modules = self.enterContext(
			patch.object(frappe, "get_all", return_value=["FCRM", "Lead Syncing"])
		)
		self.user = MagicMock()
		self.user.get_blocked_modules.return_value = []
		self.users = self.enterContext(patch.object(frappe, "get_cached_doc", return_value=self.user))
		self.cache = MagicMock()
		self.cache.get_value.return_value = None
		self.enterContext(patch.object(frappe, "cache", self.cache))
		self.incident = self.enterContext(patch.object(frappe, "log_error"))
		self.enterContext(patch.dict(api._INVENTORY_COMPLETE, clear=True))

	def test_valid_metadata_and_sales_role_grant_access_despite_unrelated_app(self):
		self.assertTrue(api.check_app_permission())
		self.modules.assert_called_once_with("Module Def", filters={"app_name": "crm"}, pluck="module_name")
		self.incident.assert_not_called()

	def test_complete_inventory_is_read_once_while_roles_and_blocks_stay_live(self):
		self.assertTrue(api.check_app_permission())
		self.user.get_blocked_modules.return_value = ["FCRM"]
		self.assertFalse(api.check_app_permission())
		self.roles.return_value = ["Employee"]
		self.assertFalse(api.check_app_permission())
		self.modules.assert_called_once()

	def test_incomplete_inventory_is_never_remembered(self):
		self.modules.return_value = ["FCRM"]
		self.assertFalse(api.check_app_permission())
		self.assertFalse(api.check_app_permission())
		self.assertEqual(self.modules.call_count, 2)

	def test_missing_role_denies_before_inventory_reads(self):
		self.roles.return_value = ["Employee"]
		self.assertFalse(api.check_app_permission())
		self.modules.assert_not_called()

	def test_guest_denied_even_with_a_sales_role(self):
		frappe.session.user = "Guest"
		self.assertFalse(api.check_app_permission())

	def test_blocked_user_module_denies_access(self):
		self.user.get_blocked_modules.return_value = ["FCRM"]
		self.assertFalse(api.check_app_permission())

	def test_globally_blocked_module_denies_access(self):
		admin = MagicMock()
		admin.get_blocked_modules.return_value = ["FCRM"]
		self.users.side_effect = [admin, self.user]
		self.assertFalse(api.check_app_permission())

	def test_none_inventory_fails_closed_and_logs_once(self):
		self.modules.return_value = None
		self.cache.get_value.side_effect = [None, 1]
		self.assertFalse(api.check_app_permission())
		self.assertFalse(api.check_app_permission())
		self.assertEqual(self.incident.call_count, 1)

	def test_incomplete_module_metadata_denies_and_emits_health_incident(self):
		self.modules.return_value = ["FCRM"]
		self.assertFalse(api.check_app_permission())
		self.incident.assert_called_once()

	def test_metadata_read_error_fails_closed(self):
		self.inventory.side_effect = OSError("modules.txt unavailable")
		self.assertFalse(api.check_app_permission())

	def test_administrator_keeps_native_bypass(self):
		frappe.session.user = "Administrator"
		self.assertTrue(api.check_app_permission())
		self.modules.assert_not_called()

	def test_packaged_module_inventory_has_importable_directories(self):
		root = Path(__file__).resolve().parents[1]
		modules = (root / "modules.txt").read_text().splitlines()
		self.assertIn("FCRM", modules)
		for module in modules:
			if module.strip():
				self.assertTrue((root / frappe.scrub(module) / "__init__.py").is_file(), module)


class TestNativeAppPermission(TestCase):
	def setUp(self):
		if "crm" not in frappe.get_installed_apps():
			self.skipTest("requires installed CRM on the disposable site")
		frappe.set_user("Administrator")
		self.savepoint = "crm_permission_" + frappe.generate_hash(length=8)
		frappe.db.savepoint(self.savepoint)

	def tearDown(self):
		frappe.set_user("Administrator")
		if hasattr(self, "savepoint"):
			frappe.db.rollback(save_point=self.savepoint)
			frappe.clear_cache()

	def _user(self, *, sales=True, blocked=False):
		doc = frappe.get_doc(
			{
				"doctype": "User",
				"email": f"crm-permission-{frappe.generate_hash(length=10)}@example.invalid",
				"first_name": "Permission regression",
				"send_welcome_email": 0,
				"roles": [{"role": "Sales User"}] if sales else [],
				"block_modules": [{"module": "FCRM"}] if blocked else [],
			}
		).insert(ignore_permissions=True)
		frappe.set_user(doc.name)

	def test_real_sales_user_with_complete_metadata_is_allowed(self):
		self._user()
		self.assertTrue(api.check_app_permission())

	def test_real_user_without_sales_roles_is_denied(self):
		self._user(sales=False)
		self.assertFalse(api.check_app_permission())

	def test_real_sales_user_with_blocked_crm_module_is_denied(self):
		self._user(blocked=True)
		self.assertFalse(api.check_app_permission())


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

	def test_system_manager_and_sales_manager_publish_views_but_seller_cannot(self):
		owner = make_user("permisos-dueno@example.com", "System Manager")
		own = self.view(user=SALES_USER)
		frappe.set_user(SALES_USER)
		with self.assertRaises(frappe.PermissionError):
			views.public(own, True)
		frappe.set_user(owner)
		views.public(own, True)
		frappe.set_user("Administrator")
		self.assertEqual(frappe.db.get_value("CRM View Settings", own, "public"), 1)
		frappe.set_user(SALES_MANAGER)
		views.public(own, False)
		frappe.set_user("Administrator")
		self.assertEqual(frappe.db.get_value("CRM View Settings", own, "public"), 0)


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


class TestAssignmentRulePermissions(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		self.key = frappe.generate_hash(length=10)
		self.manager = self.user("manager", "System Manager")
		self.seller = self.user("seller", "Sales User")
		self.lead_rule = self.rule("CRM Lead")
		self.deal_rule = self.rule("CRM Deal")
		self.other_rule = self.rule("User")

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.clear_cache(doctype="Assignment Rule")
		super().tearDown()

	def user(self, label, role):
		return (
			frappe.get_doc(
				{
					"doctype": "User",
					"email": f"assignment-{label}-{self.key}@example.invalid",
					"first_name": label,
					"send_welcome_email": 0,
					"roles": [{"role": role}],
				}
			)
			.insert()
			.name
		)

	def rule(self, doctype):
		return frappe.get_doc(
			{
				"doctype": "Assignment Rule",
				"description": "Native permission test; disabled",
				"document_type": doctype,
				"disabled": 1,
				"rule": "Round Robin",
				"assign_condition": "name != ''",
				"priority": 1,
				"users": [{"user": self.manager}],
				"assignment_days": [{"day": "Monday"}],
			}
		).insert(set_name=f"CRM settings {doctype} {self.key}")

	def test_seller_cannot_list_or_discover_configuration_capabilities(self):
		frappe.set_user(self.seller)
		with self.assertRaises(frappe.PermissionError):
			get_assignment_rules_list()
		with self.assertRaises(frappe.PermissionError):
			get_assignment_rule_access()

	def test_manager_role_does_not_replace_native_doctype_read_permission(self):
		# A fresh Frappe Assignment Rule grants System Manager, not Sales Manager.
		# No permission table is changed or mocked to obtain this refusal.
		limited = self.user("limited-manager", "Sales Manager")
		frappe.set_user(limited)
		self.assertFalse(frappe.has_permission("Assignment Rule", "read"))
		with self.assertRaises(frappe.PermissionError):
			get_assignment_rules_list()
		with self.assertRaises(frappe.PermissionError):
			duplicate_assignment_rule(self.lead_rule.name, f"Denied manager {self.key}")

	def test_seller_cannot_copy_a_rule_by_known_name(self):
		name = f"Denied {self.key}"
		frappe.set_user(self.seller)
		with self.assertRaises(frappe.PermissionError):
			duplicate_assignment_rule(self.lead_rule.name, name)
		frappe.set_user("Administrator")
		self.assertFalse(frappe.db.exists("Assignment Rule", name))

	def test_native_manager_lists_only_crm_rule_types_with_capabilities(self):
		frappe.set_user(self.manager)
		rows = {row["name"]: row for row in get_assignment_rules_list()}
		self.assertIn(self.lead_rule.name, rows)
		self.assertIn(self.deal_rule.name, rows)
		self.assertNotIn(self.other_rule.name, rows)
		self.assertTrue(all(row["document_type"] in ("CRM Lead", "CRM Deal") for row in rows.values()))
		self.assertTrue(rows[self.lead_rule.name]["users_exists"])
		self.assertTrue(rows[self.lead_rule.name]["can_write"])
		self.assertTrue(get_assignment_rule_access()["can_create"])

	def test_native_copy_preserves_source_and_creates_distinct_child_rows(self):
		before = self.lead_rule.reload().as_dict()
		frappe.set_user(self.manager)
		result = duplicate_assignment_rule(self.lead_rule.name, f"Copied {self.key}")
		self.assertNotEqual(result.name, self.lead_rule.name)
		self.assertEqual(result.owner, self.manager)
		self.assertEqual(result.document_type, "CRM Lead")
		self.assertEqual(result.users[0].user, self.manager)
		self.assertNotEqual(result.users[0].name, before.users[0].name)
		self.assertEqual(result.users[0].parent, result.name)
		self.assertEqual(self.lead_rule.reload().as_dict(), before)

	def test_manager_cannot_use_crm_copy_endpoint_for_another_doctype(self):
		frappe.set_user(self.manager)
		with self.assertRaises(frappe.PermissionError):
			duplicate_assignment_rule(self.other_rule.name, f"Wrong scope {self.key}")

	def test_blank_name_does_not_insert_a_rule(self):
		frappe.set_user(self.manager)
		before = frappe.db.count("Assignment Rule")
		with self.assertRaises(frappe.ValidationError):
			duplicate_assignment_rule(self.lead_rule.name, " ")
		self.assertEqual(frappe.db.count("Assignment Rule"), before)


OWNER = "roles-dueno@example.com"

MANAGER = "roles-gerente@example.com"

SELLER = "roles-vendedor@example.com"

OTHER_MANAGER = "roles-otro-gerente@example.com"

CLERK = "roles-contadora@example.com"


def make_user_crm_roles(email, *roles):
	rows = [{"role": role} for role in roles]
	if frappe.db.exists("User", email):
		user = frappe.get_doc("User", email)
		user.set("roles", rows)
		user.save(ignore_permissions=True)
		return email
	frappe.get_doc(
		{
			"doctype": "User",
			"email": email,
			"first_name": email.split("@")[0],
			"send_welcome_email": 0,
			"roles": rows,
		}
	).insert(ignore_permissions=True)
	return email


def hidden(email):
	return sorted(
		frappe.get_all("Block Module", filters={"parent": email, "parenttype": "User"}, pluck="module")
	)


def hide(email, *modules):
	user = frappe.get_doc("User", email)
	user.set("block_modules", [{"module": module} for module in modules])
	user.save(ignore_permissions=True)


def roles(email):
	return set(frappe.get_roles(email)) & {"System Manager", "Sales Manager", "Sales User"}


class CrmRolesCase(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		make_user_crm_roles(OWNER, "System Manager", "Sales Manager", "Sales User")
		make_user_crm_roles(MANAGER, "Sales Manager", "Sales User")
		make_user_crm_roles(OTHER_MANAGER, "Sales Manager", "Sales User")
		make_user_crm_roles(SELLER, "Sales User")

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		super().tearDown()

	def as_user(self, email, method, *args):
		frappe.set_user(email)
		try:
			return method(*args)
		finally:
			frappe.set_user("Administrator")


class TestCrmRoles(CrmRolesCase):
	def test_a_seller_changes_no_roles(self):
		calls = (
			(user_api.update_user_role, OTHER_MANAGER, "Sales User"),
			(user_api.add_existing_users, [OTHER_MANAGER], "Sales User"),
			(user_api.remove_crm_roles_from_user, OTHER_MANAGER),
		)
		for method, *args in calls:
			with self.assertRaises(frappe.PermissionError):
				self.as_user(SELLER, method, *args)
		self.assertEqual(roles(OTHER_MANAGER), {"Sales Manager", "Sales User"})

	def test_a_manager_cannot_raise_anyone_to_manager_or_owner(self):
		for new_role in ("Sales Manager", "System Manager"):
			with self.assertRaises(frappe.PermissionError):
				self.as_user(MANAGER, user_api.update_user_role, SELLER, new_role)
			with self.assertRaises(frappe.PermissionError):
				self.as_user(MANAGER, user_api.add_existing_users, [SELLER], new_role)
		self.assertEqual(roles(SELLER), {"Sales User"})

	def test_a_manager_cannot_touch_the_owner(self):
		with self.assertRaises(frappe.PermissionError):
			self.as_user(MANAGER, user_api.update_user_role, OWNER, "Sales User")
		with self.assertRaises(frappe.PermissionError):
			self.as_user(MANAGER, user_api.remove_crm_roles_from_user, OWNER)
		self.assertEqual(roles(OWNER), {"System Manager", "Sales Manager", "Sales User"})

	def test_nobody_removes_or_demotes_themselves(self):
		calls = (
			(MANAGER, user_api.remove_crm_roles_from_user, MANAGER),
			(MANAGER, user_api.update_user_role, MANAGER, "Sales User"),
			(OWNER, user_api.update_user_role, OWNER, "Sales Manager"),
		)
		for caller, method, *args in calls:
			with self.assertRaises(frappe.PermissionError):
				self.as_user(caller, method, *args)
		self.assertEqual(roles(MANAGER), {"Sales Manager", "Sales User"})
		self.assertEqual(roles(OWNER), {"System Manager", "Sales Manager", "Sales User"})

	def test_who_leads_part_of_the_sales_tree_stays_a_manager(self):
		frappe.get_doc({"doctype": "CRM Sales Hierarchy", "user": MANAGER}).insert(ignore_permissions=True)
		with self.assertRaises(frappe.ValidationError):
			self.as_user(OWNER, user_api.update_user_role, MANAGER, "Sales User")
		self.assertEqual(roles(MANAGER), {"Sales Manager", "Sales User"})

	def test_only_crm_roles_can_be_given(self):
		with self.assertRaises(frappe.ValidationError):
			self.as_user(OWNER, user_api.update_user_role, SELLER, "Accounts Manager")
		self.assertEqual(roles(SELLER), {"Sales User"})

	def test_the_owner_raises_a_seller_to_manager(self):
		self.as_user(OWNER, user_api.update_user_role, SELLER, "Sales Manager")
		self.assertEqual(roles(SELLER), {"Sales Manager", "Sales User"})

	def test_a_manager_removes_a_seller_from_crm(self):
		self.as_user(MANAGER, user_api.remove_crm_roles_from_user, SELLER)
		self.assertEqual(roles(SELLER), set())


class TestCrmRolesLeaveModulesAlone(CrmRolesCase):
	def test_role_changes_keep_each_persons_modules(self):
		hide(SELLER, "Website")
		self.as_user(OWNER, user_api.update_user_role, OTHER_MANAGER, "Sales User")
		self.as_user(OWNER, user_api.update_user_role, SELLER, "Sales Manager")
		self.as_user(OWNER, user_api.remove_crm_roles_from_user, SELLER)
		self.assertEqual(hidden(OTHER_MANAGER), [])
		self.assertEqual(hidden(SELLER), ["Website"])

	def test_a_new_admin_sees_what_the_owner_sees(self):
		hide(OWNER, "Website")
		hide(SELLER, "Website", "Contacts")
		self.as_user(OWNER, user_api.update_user_role, SELLER, "System Manager")
		self.assertEqual(hidden(SELLER), ["Website"])

	def test_an_accepted_invitation_hides_no_modules(self):
		with patch("frappe.sendmail"):
			invitation = frappe.get_doc(
				{"doctype": "CRM Invitation", "email": "roles-invitado@example.com", "role": "Sales User"}
			).insert(ignore_permissions=True)
		invitation.accept()
		self.assertEqual(roles("roles-invitado@example.com"), {"Sales User"})
		self.assertEqual(hidden("roles-invitado@example.com"), [])


class TestHiddenModules(CrmRolesCase):
	def setUp(self):
		super().setUp()
		hide(OWNER, "Website")
		hide(SELLER, "Website", "Contacts")
		frappe.get_doc(
			{
				"doctype": "Module Profile",
				"module_profile_name": "roles-perfil-caja",
				"block_modules": [{"module": "Contacts"}],
			}
		).insert(ignore_permissions=True)
		profiled = frappe.get_doc("User", OTHER_MANAGER)
		profiled.module_profile = "roles-perfil-caja"
		profiled.save(ignore_permissions=True)

	def test_the_owner_counts_what_they_see_and_a_crm_user_does_not(self):
		make_user_crm_roles(CLERK, "Accounts User")
		hide(CLERK, "Contacts")
		counts = self.as_user(OWNER, user_api.hidden_modules)
		self.assertEqual(counts.get(SELLER), 1)
		self.assertNotIn(OTHER_MANAGER, counts)
		self.assertNotIn(CLERK, counts)
		with self.assertRaises(frappe.PermissionError):
			self.as_user(MANAGER, user_api.hidden_modules)

	def test_the_owner_shows_what_they_see_and_keeps_what_they_hide(self):
		with self.assertRaises(frappe.PermissionError):
			self.as_user(MANAGER, user_api.show_my_modules, SELLER)
		self.assertEqual(hidden(SELLER), ["Contacts", "Website"])
		self.as_user(OWNER, user_api.show_my_modules, SELLER)
		self.assertEqual(hidden(SELLER), ["Website"])

	def test_a_module_profile_keeps_its_modules(self):
		with self.assertRaises(frappe.ValidationError):
			self.as_user(OWNER, user_api.show_my_modules, OTHER_MANAGER)
		self.assertEqual(hidden(OTHER_MANAGER), ["Contacts"])


class TestGetCapabilities(IntegrationTestCase):
	def test_reports_installed_apps_for_crm_session(self):
		# Administrator (the test session) holds System Manager: real installed list.
		result = capabilities.get_capabilities()
		self.assertIsInstance(result["installed_apps"], list)
		self.assertIn("frappe", result["installed_apps"])
		self.assertIn("crm", result["installed_apps"])

	def test_passes_through_the_site_list_without_the_addon(self):
		with patch.object(capabilities, "get_installed_apps", return_value=["frappe", "erpnext", "crm"]):
			result = capabilities.get_capabilities()
		self.assertEqual(result, {"installed_apps": ["frappe", "erpnext", "crm"]})
		self.assertNotIn("doco_marketing", result["installed_apps"])

	def test_passes_through_the_site_list_with_the_addon(self):
		with patch.object(
			capabilities, "get_installed_apps", return_value=["frappe", "crm", "doco_marketing"]
		):
			result = capabilities.get_capabilities()
		self.assertIn("doco_marketing", result["installed_apps"])

	def test_non_crm_session_is_rejected_before_any_lookup(self):
		with (
			patch.object(capabilities, "get_session_role_flags", side_effect=frappe.PermissionError),
			patch.object(capabilities, "get_installed_apps") as apps,
		):
			with self.assertRaises(frappe.PermissionError):
				capabilities.get_capabilities()
			apps.assert_not_called()


class TestCrmUserList(IntegrationTestCase):
	# Every row carried all of the user's Frappe roles and the CRM users went out
	# twice: 61 KB here for 77 users (76 KB with everyone, for an admin).
	SHOWN = frozenset(
		("name", "email", "enabled", "user_image", "full_name", "user_type", "role", "is_telephony_agent")
	)

	def test_rows_hold_only_what_the_spa_reads(self):
		users, crm_users = session.get_users()
		self.assertEqual(users, crm_users)
		admin = next(row for row in crm_users if row.name == "Administrator")
		self.assertEqual(admin.role, "System Manager")
		for row in crm_users:
			self.assertLessEqual(set(row), self.SHOWN)

	def test_once_sends_the_crm_users_one_time(self):
		_, crm_users = session.get_users()
		self.assertEqual(session.get_users(once="1"), [crm_users])
		(everyone,) = session.get_users(include_all="1", once="1")
		self.assertEqual(everyone, session.get_users(include_all="1")[0])
		self.assertLessEqual({row.name for row in crm_users}, {row.name for row in everyone})

	def test_include_all_stays_with_system_managers(self):
		with patch.object(session, "get_session_role_flags", return_value={"is_system_manager": False}):
			(rows,) = session.get_users(include_all="1", once="1")
		self.assertEqual(rows, session.get_users(once="1")[0])


class VerticalCapabilitiesTests(TestCase):
	def setUp(self):
		self.local = SimpleNamespace(response={}, message_log=[])
		self.doc = Mock()
		self.apps = ["frappe", "crm"]
		for item in (
			patch.object(frappe, "local", self.local),
			patch.object(frappe, "session", SimpleNamespace(user="fictional")),
			patch.object(frappe, "db", SimpleNamespace(get_value=lambda *args: True)),
			patch.object(frappe, "get_doc", return_value=self.doc),
			patch.object(capabilities, "get_session_role_flags"),
			patch.object(capabilities, "get_installed_apps", side_effect=lambda: self.apps),
		):
			item.start()
			self.addCleanup(item.stop)

	def test_core_only_is_empty_and_permission_checked_without_optional_imports(self):
		with patch.dict("sys.modules", {"doco": None}):
			result = capabilities.get_vertical_config({"doctype": "CRM Deal", "name": "fictional"})
		self.assertEqual(result["providers"], [])
		self.assertEqual(result["sections"], [])
		self.doc.check_permission.assert_called_once_with("read")

	def test_denied_context_stops_before_discovery(self):
		self.doc.check_permission.side_effect = frappe.PermissionError
		with self.assertRaises(frappe.PermissionError):
			capabilities.get_vertical_config({"doctype": "CRM Deal", "name": "denied"})

	def test_arbitrary_entity_inputs_rejected(self):
		for entity in (
			{"doctype": "Patient", "name": "x"},
			[],
			True,
			False,
			1,
			1.0,
			"x" * 513,
			{"doctype": "CRM Deal", "name": "x", "provider": "evil"},
		):
			with self.subTest(entity=entity), self.assertRaises(frappe.ValidationError):
				capabilities.get_vertical_config(entity)
		self.doc.check_permission.assert_not_called()

	def test_old_doco_and_bad_layout_do_not_break_core(self):
		self.apps += ["doco"]
		with (
			patch.dict("sys.modules", {"doco.crm.api": None}),
			patch("doco.docoutils.boot.get_active_vertical_config", side_effect=RuntimeError("sensitive")),
		):
			result = capabilities.get_vertical_config()
		self.assertEqual(result["providers"], [])
		self.assertNotIn("sensitive", str(result))

	def test_legacy_sections_require_their_actual_apps_and_ignore_unsafe_props(self):
		self.apps += ["doco", "taller"]
		sections = [
			{
				"enabled": 1,
				"vue_component": "RepairOrdersSection",
				"render_in": "data_tab",
				"config": {"docname": "other-record", "onClick": "evil", "initiallyOpen": True},
			},
			{"enabled": 1, "vue_component": "DealDocumentsSection", "render_in": "data_tab"},
			{"enabled": 1, "vue_component": "ArbitraryComponent", "render_in": "data_tab"},
		]
		with (
			patch("doco.crm.api.discover", return_value={"providers": []}),
			patch("doco.docoutils.boot.get_active_vertical_config", return_value={"sections": sections}),
			patch.object(frappe, "has_permission", return_value=True),
		):
			result = capabilities.get_vertical_config()
		self.assertEqual([s["vue_component"] for s in result["sections"]], ["RepairOrdersSection"])
		self.assertEqual(result["sections"][0]["config"], {"initiallyOpen": True})
		self.assertNotIn("other-record", str(result))


class TestFrameworkGate(IntegrationTestCase):
	def request(self, path="/api/method/ping", **form):
		return (
			patch.object(frappe.local, "request", SimpleNamespace(path=path), create=True),
			patch.dict(frappe.local.form_dict, form, clear=True),
		)

	def unsupported(self):
		return patch.object(framework, "missing", return_value=["VERSION_HISTORY_FILTER_VERSION"])

	def check(self, path="/api/method/ping", **form):
		request, form_dict = self.request(path, **form)
		with self.unsupported(), request, form_dict:
			framework.check_request()

	def test_non_crm_requests_keep_working(self):
		self.check()
		self.check("/app/sales-invoice")
		self.check("/api/method/frappe.desk.form.load.getdoc", doctype="Sales Invoice")
		self.check("/api/resource/Customer")

	def test_crm_surfaces_fail_closed(self):
		for path, form in (
			("/crm/deals", {}),
			("/api/method/crm.api.doc.get_data", {}),
			("/api/method/frappe.desk.form.load.getdoc", {"doctype": "CRM Deal"}),
			("/api/method/frappe.desk.form.load.getdocinfo", {"doctype": "CRM Lead"}),
			("/api/method/frappe.client.get_list", {"reference_doctype": "CRM Deal"}),
			("/api/resource/CRM%20Lead/any", {}),
			("/api/v2/document/CRM Pipeline/any", {}),
			("/", {"cmd": "crm.api.session.get_users"}),
		):
			with self.subTest(path=path, form=form), self.assertRaises(frappe.PermissionError):
				self.check(path, **form)

	def test_jobs_install_and_migrate_only_warn(self):
		with self.unsupported():
			framework.check_job(method="frappe.email.queue.flush")
			framework.before_install()
			framework.before_migrate()
			with self.assertRaises(frappe.PermissionError):
				framework.check_job(method="crm.api.whatsapp.notify_agent")

	def test_missing_reports_each_absent_marker(self):
		from frappe.core.doctype.version import version

		with patch.object(version, "VERSION_HISTORY_FILTER_VERSION", 0, create=True):
			self.assertIn("VERSION_HISTORY_FILTER_VERSION", framework.missing())

	def test_supported_base_passes_everything(self):
		with patch.object(framework, "missing", return_value=[]):
			request, form_dict = self.request("/crm/deals")
			with request, form_dict:
				framework.check_request()
			framework.check_job(method="crm.api.whatsapp.notify_agent")


class TestAuditBoundaries(TestCase):
	def test_record_endpoints_reject_before_loading_data(self):
		for endpoint in (get_deal_contacts, get_call_log):
			with (
				self.subTest(endpoint=endpoint.__name__),
				patch.object(frappe, "has_permission", return_value=False),
				patch.object(frappe, "throw", side_effect=frappe.PermissionError),
				patch.object(frappe, "get_all") as query,
				patch.object(frappe, "get_cached_doc") as cached,
			):
				with self.assertRaises(frappe.PermissionError):
					endpoint("restricted-record")
				# Translating the denial may lazily load native Translation rows.
				# No business document may be queried before permission succeeds.
				for call in query.call_args_list:
					self.assertEqual(call.args[0], "Translation")
				cached.assert_not_called()

	def test_timeline_field_catalog_respects_readable_permlevels(self):
		fields = [
			SimpleNamespace(fieldname="public", label="Public", options="", permlevel=0, fieldtype="Data"),
			SimpleNamespace(fieldname="private", label="Private", options="", permlevel=1, fieldtype="Data"),
			SimpleNamespace(fieldname="masked", label="Masked", options="", permlevel=0, fieldtype="Data"),
			SimpleNamespace(
				fieldname="password", label="Secret", options="", permlevel=0, fieldtype="Password"
			),
		]
		for allowed, expected in (([], {"public"}), ([1], {"public", "private"})):
			with (
				self.subTest(allowed=allowed),
				patch("crm.api.activities.get_permlevel_access", return_value=allowed),
				patch.object(
					frappe,
					"get_meta",
					return_value=SimpleNamespace(fields=fields, get_masked_fields=lambda: [fields[2]]),
				),
			):
				self.assertEqual(set(get_readable_fields("CRM Lead")), expected)

	def test_link_preview_restores_author_session_even_when_query_fails(self):
		for query_error in (False, True):
			session_data = {"marker": "preserve"}
			session = SimpleNamespace(user="author", sid="original-session", data=session_data)

			def switch_user(user):
				session.user, session.sid, session.data = user, user, {}

			with (
				self.subTest(query_error=query_error),
				patch.object(frappe, "session", session),
				patch.object(frappe, "db", SimpleNamespace(exists=lambda *args: True)),
				patch("crm.www.crm_form.guest_can_select", return_value=True),
				patch.object(frappe, "get_meta", return_value=SimpleNamespace(title_field="name")),
				patch.object(frappe, "set_user", side_effect=switch_user),
				patch.object(frappe, "get_list", return_value=[{"name": "Option"}]) as query,
			):
				if query_error:
					query.side_effect = RuntimeError("query failed")
					with self.assertRaises(RuntimeError):
						_link_field_options("CRM Industry")
				else:
					self.assertEqual(
						_link_field_options("CRM Industry"), [{"value": "Option", "label": "Option"}]
					)
				self.assertEqual((session.user, session.sid), ("author", "original-session"))
				self.assertIs(session.data, session_data)


def adapt(module, method, **values):
	function = unwrap(getattr(import_module(module), method))
	# Python/Frappe releases differ in lazy annotation evaluation; exercise actual hints.
	with patch.object(function, "__annotations__", get_type_hints(function)):
		return transform_parameter_types(function, (), values)[1]


class TestAPIInputAnnotations(unittest.TestCase):
	def test_vertical_context_keeps_json_types_for_its_existing_validation_response(self):
		for value in (None, True, False, 1, 1.0, [], {}, '{"doctype":"CRM Lead","name":"fictional"}'):
			with self.subTest(value=value):
				result = adapt("crm.api.capabilities", "get_vertical_config", entity=value)["entity"]
				self.assertIs(type(result), type(value))
				self.assertEqual(result, value)

	def test_generation_booleans_and_floats_are_not_coerced_to_valid_integers(self):
		from crm.api import conversations

		for module, method in (
			("crm.api.conversations", "apply_control"),
			("crm.api.outbox", "queue_message"),
			("crm.api.automation", "route_conversation"),
			("crm.api.provider_control", "verify"),
		):
			for value in (True, False, 1.0, 1.5):
				with self.subTest(method=method, value=value):
					result = adapt(module, method, expected_generation=value)["expected_generation"]
					self.assertIs(type(result), type(value))
					with (
						patch.object(frappe, "throw", side_effect=frappe.ValidationError),
						self.assertRaises(frappe.ValidationError),
					):
						conversations._generation(result)

	def test_webchat_enabled_float_stays_invalid_for_strict_endpoint_check(self):
		result = adapt("crm.api.webchat", "configure_channel", enabled=1.0)["enabled"]
		self.assertIs(type(result), float)

	def test_webchat_guest_json_reaches_its_controlled_validation_envelope_unchanged(self):
		parameters = {
			"get_channel": ("profile", "public_origin"),
			"bootstrap": ("channel_id",),
			"history": ("channel_id", "cursor"),
			"send": ("channel_id", "request_id", "text"),
			"revoke": ("channel_id",),
		}
		for method, names in parameters.items():
			for name in names:
				for value in (None, True, 1, 1.0, "fictional", [], {}):
					with self.subTest(method=method, argument=name, value=value):
						result = adapt("crm.api.webchat", method, **{name: value})[name]
						self.assertIs(type(result), type(value))
						self.assertEqual(result, value)


USER_API = Path(__file__).resolve().parents[1] / "api" / "user.py"


def _stub():
	stub = types.ModuleType("frappe")
	stub.session = types.SimpleNamespace(user="owner@example.test")
	stub.AuthenticationError = type("AuthenticationError", (Exception,), {})

	def throw(message, *args, **kwargs):
		raise RuntimeError(message)

	stub.throw = throw
	stub._ = lambda text: text
	stub.whitelist = lambda *args, **kwargs: (lambda fn: fn)
	stub.only_for = lambda *args, **kwargs: None

	tracker = MagicMock()
	tracker.is_user_allowed.return_value = True
	auth = types.ModuleType("frappe.auth")
	auth.LoginAttemptTracker = MagicMock(return_value=tracker)
	rate_limiter = types.ModuleType("frappe.rate_limiter")
	rate_limiter.rate_limit = lambda *args, **kwargs: (lambda fn: fn)
	utils = types.ModuleType("frappe.utils")
	utils.cint = lambda value: int(value or 0)
	password = types.ModuleType("frappe.utils.password")
	password.check_password = MagicMock(return_value="owner@example.test")
	password.update_password = MagicMock()
	user_doctype = types.ModuleType("frappe.core.doctype.user.user")
	user_doctype.test_password_strength = lambda new_password: {
		"feedback": {"password_policy_validation_passed": True}
	}
	modules = {
		"frappe": stub,
		"frappe.auth": auth,
		"frappe.rate_limiter": rate_limiter,
		"frappe.utils": utils,
		"frappe.utils.password": password,
		"frappe.core": types.ModuleType("frappe.core"),
		"frappe.core.doctype": types.ModuleType("frappe.core.doctype"),
		"frappe.core.doctype.user": types.ModuleType("frappe.core.doctype.user"),
		"frappe.core.doctype.user.user": user_doctype,
	}
	return modules, password.update_password


def _change(**kwargs):
	modules, update = _stub()
	with patch.dict(sys.modules, modules):
		spec = importlib.util.spec_from_file_location("crm_api_user_under_test", USER_API)
		module = importlib.util.module_from_spec(spec)
		spec.loader.exec_module(module)
		module.change_password(old_password="Old1!aaa", new_password="New2@bbbb", **kwargs)
	return update


class TestChangePasswordSessions(TestCase):
	def test_other_sessions_stay_unless_asked(self):
		update = _change()
		update.assert_called_once_with(user="owner@example.test", pwd="New2@bbbb", logout_all_sessions=False)

	def test_asked_to_it_signs_out_the_other_devices(self):
		update = _change(logout_others=1)
		update.assert_called_once_with(user="owner@example.test", pwd="New2@bbbb", logout_all_sessions=True)


class TestBulkDeleteUnlinksFirst(TestCase):
	"""delete_bulk_docs unlinks each document all-or-nothing and deletes only what it unlinked."""

	def run_bulk(self, items, linked, *, delete_linked=False):
		"""`linked` maps a document to its linked records, or to an exception to raise."""

		def linked_of(doctype, docname):
			value = linked[docname]
			if isinstance(value, Exception):
				raise value
			return value

		with (
			patch.object(doc_api.frappe.db, "exists", return_value=True),
			patch.object(doc_api.frappe.db, "savepoint") as savepoint,
			patch.object(doc_api.frappe.db, "rollback") as rollback,
			patch.object(doc_api.frappe, "msgprint") as msgprint,
			patch.object(doc_api.frappe, "log_error") as log_error,
			patch.object(doc_api.frappe, "enqueue") as enqueue,
			patch.object(doc_api, "get_linked_docs_of_document", side_effect=linked_of),
			patch.object(doc_api, "remove_linked_doc_reference") as unlink,
			patch("frappe.desk.reportview.delete_bulk") as delete_bulk,
		):
			result = unwrap(doc_api.delete_bulk_docs)("CRM Lead", json_items(items), delete_linked)
		return SimpleNamespace(
			result=result,
			savepoint=savepoint,
			rollback=rollback,
			msgprint=msgprint,
			log_error=log_error,
			unlink=unlink,
			delete_bulk=delete_bulk,
			enqueue=enqueue,
		)

	def test_everything_unlinked_is_deleted(self):
		linked = {"a": [{"reference_doctype": "ToDo", "reference_docname": "t1"}], "b": []}
		run = self.run_bulk(["a", "b"], linked)
		self.assertEqual(run.result, "success")
		run.delete_bulk.assert_called_once_with("CRM Lead", ["a", "b"])
		run.unlink.assert_called_once()
		run.msgprint.assert_not_called()

	def test_a_document_that_cannot_be_unlinked_is_put_back_and_not_deleted(self):
		linked = {"a": [], "b": frappe.ValidationError("refused")}
		run = self.run_bulk(["a", "b"], linked)
		self.assertEqual(run.result, "partial")
		run.delete_bulk.assert_called_once_with("CRM Lead", ["a"])
		run.rollback.assert_called_once_with(save_point="crm_bulk_unlink")
		run.log_error.assert_called_once()
		self.assertIn("b", run.msgprint.call_args.args[0])

	def test_unlinking_comes_before_deleting(self):
		order = []
		linked = {"a": [{"reference_doctype": "ToDo", "reference_docname": "t1"}]}
		with (
			patch.object(doc_api.frappe.db, "exists", return_value=True),
			patch.object(doc_api.frappe.db, "savepoint"),
			patch.object(doc_api, "get_linked_docs_of_document", side_effect=lambda *_: linked["a"]),
			patch.object(
				doc_api, "remove_linked_doc_reference", side_effect=lambda *a, **k: order.append("unlink")
			),
			patch("frappe.desk.reportview.delete_bulk", side_effect=lambda *a, **k: order.append("delete")),
		):
			unwrap(doc_api.delete_bulk_docs)("CRM Lead", json_items(["a"]))
		self.assertEqual(order, ["unlink", "delete"])

	def test_nothing_left_to_delete_runs_no_delete(self):
		run = self.run_bulk(["a"], {"a": frappe.PermissionError("no")})
		self.assertEqual(run.result, "partial")
		run.delete_bulk.assert_not_called()

	def test_many_documents_go_to_the_queue_without_the_kept_ones(self):
		names = [f"d{i}" for i in range(12)]
		linked = {name: [] for name in names}
		linked["d3"] = frappe.ValidationError("refused")
		run = self.run_bulk(names, linked)
		sent = run.enqueue.call_args.kwargs["items"]
		self.assertEqual(len(sent), 11)
		self.assertNotIn("d3", sent)
		run.delete_bulk.assert_not_called()

	def test_a_link_that_refuses_the_change_is_not_swallowed(self):
		bad = SimpleNamespace(update=lambda *_: None, get=lambda *_: None)

		def refuse(*_, **__):
			raise frappe.ValidationError("refused")

		bad.save = refuse
		bad.get = lambda key, default=None: None
		with patch.object(doc_api.frappe, "get_doc", return_value=bad):
			with self.assertRaises(frappe.ValidationError):
				doc_api.remove_doc_link("ToDo", "t1")
			with self.assertRaises(frappe.ValidationError):
				doc_api.remove_contact_link("CRM Lead", "l1")

	def test_a_link_already_gone_is_skipped(self):
		with patch.object(doc_api.frappe, "get_doc", side_effect=frappe.DoesNotExistError):
			self.assertIsNone(doc_api.remove_doc_link("ToDo", "t1"))
			self.assertIsNone(doc_api.remove_contact_link("CRM Lead", "l1"))


def json_items(items):
	return json.dumps(items)


class TestWritesRefuseGet(TestCase):
	"""A GET carries no CSRF token and a top-level link sends the session cookie: these writes take POST only."""

	def endpoints(self):
		from crm.api import whatsapp

		return (
			doc_api.update_quick_filters,
			doc_api.remove_assignments,
			doc_api.remove_linked_doc_reference,
			doc_api.delete_bulk_docs,
			api.invite_by_email,
			user_api.change_password,
			user_api.add_existing_users,
			user_api.update_user_role,
			user_api.remove_crm_roles_from_user,
			whatsapp.create_whatsapp_message,
			whatsapp.send_whatsapp_template,
			whatsapp.react_on_whatsapp_message,
		)

	def check(self, method, endpoint):
		from frappe.handler import is_valid_http_method

		missing = object()
		before = getattr(frappe.local, "request", missing)
		frappe.local.request = SimpleNamespace(method=method)
		try:
			is_valid_http_method(endpoint)
		finally:
			if before is missing:
				del frappe.local.request
			else:
				frappe.local.request = before

	def test_get_is_refused(self):
		for endpoint in self.endpoints():
			with self.subTest(endpoint=endpoint.__name__), self.assertRaises(frappe.PermissionError):
				self.check("GET", endpoint)

	def test_post_still_reaches_them(self):
		for endpoint in self.endpoints():
			with self.subTest(endpoint=endpoint.__name__):
				self.check("POST", endpoint)
