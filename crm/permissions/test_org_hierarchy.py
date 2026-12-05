# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from unittest import mock

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils.nestedset import rebuild_tree

from crm.api.activities import get_activities
from crm.permissions.org_hierarchy import (
	admit,
	batched_record_checks,
	get_call_log_permission_query_conditions,
	get_deal_permission_query_conditions,
	get_lead_permission_query_conditions,
	has_deal_permission,
	has_lead_permission,
	hierarchy_enabled,
)


class TestOrgHierarchy(IntegrationTestCase):
	"""
	Hierarchy structure used in tests:
	  manager@hier.test  (root)
	  ├── rep1@hier.test
	  └── rep2@hier.test
	  outsider@hier.test  (not in the hierarchy)
	"""

	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		# Create test users
		make_user("manager@hier.test", roles=["Sales Manager"])
		make_user("rep1@hier.test", roles=["Sales User"])
		make_user("rep2@hier.test", roles=["Sales User"])
		make_user("outsider@hier.test", roles=["Sales User"])

		# Build hierarchy
		mgr = make_hierarchy_node("manager@hier.test", is_group=1)
		make_hierarchy_node("rep1@hier.test", reports_to=mgr.name)
		make_hierarchy_node("rep2@hier.test", reports_to=mgr.name)
		rebuild_tree("CRM Sales Hierarchy")

		settings = frappe.get_single("FCRM Settings")
		settings.enable_sales_hierarchy = 1
		# This suite is about the CRM Sales Hierarchy tree, not the organization chart.
		settings.sales_hierarchy_own_tree = 1
		settings.save(ignore_permissions=True)

	@classmethod
	def tearDownClass(cls):
		super().tearDownClass()

	def setUp(self):
		frappe.db.savepoint("test_org_hierarchy")

	def tearDown(self):
		frappe.db.rollback(save_point="test_org_hierarchy")

	# ------------------------------------------------------------------
	# hierarchy_enabled
	# ------------------------------------------------------------------

	def test_hierarchy_is_enabled(self):
		self.assertTrue(hierarchy_enabled())

	# ------------------------------------------------------------------
	# Lead permissions -- owner-based
	# ------------------------------------------------------------------

	def test_owner_can_read_own_lead(self):
		lead = make_lead("rep1@hier.test")
		self.assertTrue(has_lead_permission(lead, "read", "rep1@hier.test"))

	def test_manager_can_read_direct_report_lead(self):
		lead = make_lead("rep1@hier.test")
		self.assertTrue(has_lead_permission(lead, "read", "manager@hier.test"))

	def test_manager_can_read_any_report_lead(self):
		lead = make_lead("rep2@hier.test")
		self.assertTrue(has_lead_permission(lead, "read", "manager@hier.test"))

	def test_sibling_cannot_read_peer_lead(self):
		lead = make_lead("rep1@hier.test")
		self.assertFalse(has_lead_permission(lead, "read", "rep2@hier.test"))

	def test_outsider_cannot_read_team_lead(self):
		lead = make_lead("rep1@hier.test")
		self.assertFalse(has_lead_permission(lead, "read", "outsider@hier.test"))

	def test_administrator_always_has_permission(self):
		lead = make_lead("rep1@hier.test")
		self.assertTrue(has_lead_permission(lead, "read", "Administrator"))

	def test_sales_user_can_create_lead(self):
		new_lead = frappe.get_doc({"doctype": "CRM Lead", "lead_owner": "rep1@hier.test"})
		self.assertTrue(has_lead_permission(new_lead, "create", "rep1@hier.test"))

	# ------------------------------------------------------------------
	# Lead permissions -- ToDo-based
	# ------------------------------------------------------------------

	def test_direct_assignee_can_read_lead(self):
		lead = make_lead("rep1@hier.test")
		assign_todo("CRM Lead", lead.name, "outsider@hier.test")
		self.assertTrue(has_lead_permission(lead, "read", "outsider@hier.test"))

	def test_cancelled_todo_does_not_grant_access(self):
		lead = make_lead("rep1@hier.test")
		assign_todo("CRM Lead", lead.name, "outsider@hier.test", status="Cancelled")
		self.assertFalse(has_lead_permission(lead, "read", "outsider@hier.test"))

	def test_manager_can_read_lead_assigned_to_report(self):
		lead = make_lead("outsider@hier.test")
		assign_todo("CRM Lead", lead.name, "rep1@hier.test")
		self.assertTrue(has_lead_permission(lead, "read", "manager@hier.test"))

	# ------------------------------------------------------------------
	# Deal permissions
	# ------------------------------------------------------------------

	def test_manager_can_read_report_deal(self):
		deal = make_deal("rep2@hier.test")
		self.assertTrue(has_deal_permission(deal, "read", "manager@hier.test"))

	def test_peer_cannot_read_sibling_deal(self):
		deal = make_deal("rep2@hier.test")
		self.assertFalse(has_deal_permission(deal, "read", "rep1@hier.test"))

	def test_deal_activities_skip_lead_the_user_cannot_read(self):
		lead = make_lead("rep2@hier.test")
		deal = make_deal("rep1@hier.test")
		frappe.db.set_value("CRM Deal", deal.name, "lead", lead.name)

		frappe.set_user("rep1@hier.test")
		try:
			activities, calls, notes, tasks, attachments = get_activities(deal.name)
		finally:
			frappe.set_user("Administrator")

		# the deal's own timeline loads instead of the lead check failing the call
		self.assertTrue(any(a["activity_type"] == "creation" for a in activities))

		# the lead's history stays hidden
		self.assertEqual(calls, [])
		self.assertEqual(notes, [])
		self.assertEqual(tasks, [])
		self.assertEqual(attachments, [])

	# ------------------------------------------------------------------
	# Permission query conditions
	# ------------------------------------------------------------------

	def test_query_conditions_empty_for_administrator(self):
		self.assertFalse(get_lead_permission_query_conditions("Administrator"))

	def test_query_conditions_non_empty_for_regular_user(self):
		self.assertTrue(get_lead_permission_query_conditions("rep1@hier.test"))

	def test_report_with_child_table_field_does_not_raise(self):
		make_lead("rep1@hier.test")
		self.assertTrue(get_lead_permission_query_conditions("rep1@hier.test"))
		frappe.set_user("rep1@hier.test")
		try:
			frappe.get_list(
				"CRM Lead",
				fields=["name", "`tabCRM Products`.`amount`"],
				limit_page_length=5,
			)
		finally:
			frappe.set_user("Administrator")

	def test_all_query_conditions_are_namespaced(self):
		# Every column in the emitted condition must carry its table prefix, otherwise a
		# report that joins a child table makes bare `name`/`doco_shop` ambiguous and the
		# whole query errors out for restricted users. CRM Call Log is ours, so the
		# upstream fix did not cover it.
		for doctype, getter in (
			("CRM Lead", get_lead_permission_query_conditions),
			("CRM Deal", get_deal_permission_query_conditions),
			("CRM Call Log", get_call_log_permission_query_conditions),
		):
			with self.subTest(doctype=doctype):
				cond = getter("rep1@hier.test")
				self.assertTrue(cond, f"expected a non-empty condition for {doctype}")
				self.assertIn(f"`tab{doctype}`.", cond)

	# ------------------------------------------------------------------
	# Assistant read-only role
	# ------------------------------------------------------------------

	def test_assistant_reader_reads_every_lead_and_deal_but_never_writes(self):
		from crm.permissions.org_hierarchy import ASSISTANT_READER_ROLE

		if not frappe.db.exists("Role", ASSISTANT_READER_ROLE):
			frappe.get_doc({"doctype": "Role", "role_name": ASSISTANT_READER_ROLE, "desk_access": 0}).insert(
				ignore_permissions=True
			)
		reader = make_user("assistant-reader@hier.test", roles=["Sales User", ASSISTANT_READER_ROLE])
		lead, deal = make_lead("rep1@hier.test"), make_deal("rep2@hier.test")
		self.assertFalse(get_lead_permission_query_conditions(reader.name))
		self.assertFalse(get_deal_permission_query_conditions(reader.name))
		self.assertTrue(has_lead_permission(lead, "read", reader.name))
		self.assertTrue(has_deal_permission(deal, "read", reader.name))
		for ptype in ("write", "delete", "share", "submit"):
			with self.subTest(ptype=ptype):
				self.assertFalse(has_lead_permission(lead, ptype, reader.name))
				self.assertFalse(has_deal_permission(deal, ptype, reader.name))
		# Call logs and every other user keep the hierarchy scope.
		self.assertTrue(get_call_log_permission_query_conditions(reader.name))
		self.assertFalse(has_lead_permission(lead, "read", "outsider@hier.test"))

	# ------------------------------------------------------------------
	# Batched record checks
	# ------------------------------------------------------------------

	def page(self):
		"""Leads and deals of every owner, one lead assigned to the outsider, one cancelled."""
		leads = [make_lead(owner) for owner in ("rep1@hier.test", "rep2@hier.test", "outsider@hier.test")]
		assign_todo("CRM Lead", leads[0].name, "outsider@hier.test")
		assign_todo("CRM Lead", leads[1].name, "outsider@hier.test", status="Cancelled")
		deals = [make_deal(owner) for owner in ("rep1@hier.test", "rep2@hier.test", "outsider@hier.test")]
		return [("CRM Lead", has_lead_permission, lead) for lead in leads] + [
			("CRM Deal", has_deal_permission, deal) for deal in deals
		]

	USERS = ("manager@hier.test", "rep1@hier.test", "rep2@hier.test", "outsider@hier.test", "Administrator")

	def test_a_batched_page_answers_as_each_record_alone_with_one_query(self):
		page = self.page()
		alone = {
			(user, doc.name): check(doc, "read", user) for user in self.USERS for _dt, check, doc in page
		}
		for user in self.USERS:
			with self.subTest(user=user), batched_record_checks():
				for doctype in ("CRM Lead", "CRM Deal"):
					admit(doctype, [doc.name for dt, _check, doc in page if dt == doctype], user)
				with mock.patch.object(frappe.db, "sql", side_effect=AssertionError("a query per record")):
					for _dt, check, doc in page:
						self.assertEqual(check(doc, "read", user), alone[(user, doc.name)], doc.name)
		# The page is mixed: the comparison covers both answers.
		self.assertEqual(set(alone.values()), {True, False})

	def test_one_query_decides_a_page_of_any_size(self):
		few, many = (
			[make_deal("rep1@hier.test") for _ in range(2)],
			[make_deal("rep2@hier.test") for _ in range(6)],
		)

		def statements(deals):
			real, calls = frappe.db.sql, []

			def counting(*args, **kwargs):
				calls.append(args)
				return real(*args, **kwargs)

			with batched_record_checks(), mock.patch.object(frappe.db, "sql", side_effect=counting):
				admit("CRM Deal", [deal.name for deal in deals], "manager@hier.test")
				for deal in deals:
					self.assertTrue(has_deal_permission(deal, "read", "manager@hier.test"))
			return len(calls)

		statements(few)  # warm the settings and role caches
		self.assertEqual(statements(few), statements(many))

	def test_outside_the_scope_each_record_is_read_again(self):
		lead = make_lead("rep1@hier.test")
		admit("CRM Lead", [lead.name], "rep2@hier.test")  # outside a scope: remembers nothing
		with mock.patch.object(frappe.db, "sql", wraps=frappe.db.sql) as sql:
			self.assertFalse(has_lead_permission(lead, "read", "rep2@hier.test"))
		self.assertTrue(sql.called)
		with batched_record_checks():
			admit("CRM Lead", [lead.name], "rep2@hier.test")
			frappe.db.set_value("CRM Lead", lead.name, "lead_owner", "rep2@hier.test")
			lead.reload()
			# A page is decided once: inside the scope its answer holds, nested scopes too…
			self.assertFalse(has_lead_permission(lead, "read", "rep2@hier.test"))
			with batched_record_checks():
				self.assertFalse(has_lead_permission(lead, "read", "rep2@hier.test"))
		# …and once the scope ends the record is read again.
		self.assertTrue(has_lead_permission(lead, "read", "rep2@hier.test"))

	def test_a_batch_never_answers_a_create_or_a_record_it_was_not_asked(self):
		lead, other = make_lead("rep1@hier.test"), make_lead("rep1@hier.test")
		with batched_record_checks():
			admit("CRM Lead", [lead.name], "rep2@hier.test")
			new = frappe.get_doc({"doctype": "CRM Lead", "lead_owner": "rep2@hier.test"})
			self.assertTrue(has_lead_permission(new, "create", "rep2@hier.test"))
			assign_todo("CRM Lead", other.name, "rep2@hier.test")
			self.assertTrue(has_lead_permission(other, "read", "rep2@hier.test"))
			# Another user's answers are their own.
			self.assertTrue(has_lead_permission(lead, "read", "rep1@hier.test"))

	# ------------------------------------------------------------------
	# Hierarchy disabled
	# ------------------------------------------------------------------

	def test_hierarchy_disabled_sales_user_still_restricted_to_own(self):
		settings = frappe.get_single("FCRM Settings")
		settings.enable_sales_hierarchy = 0
		settings.save(ignore_permissions=True)
		try:
			lead = make_lead("rep1@hier.test")
			# Sales User default: cannot read another user's lead even when feature is off
			self.assertFalse(has_lead_permission(lead, "read", "outsider@hier.test"))
			# Sales Manager default: sees everything when feature is off
			self.assertTrue(has_lead_permission(lead, "read", "manager@hier.test"))
		finally:
			settings.enable_sales_hierarchy = 1
			settings.save(ignore_permissions=True)

	def test_query_conditions_when_hierarchy_disabled(self):
		settings = frappe.get_single("FCRM Settings")
		settings.enable_sales_hierarchy = 0
		settings.save(ignore_permissions=True)
		try:
			# Sales User still gets a filter (own + assigned)
			self.assertTrue(get_lead_permission_query_conditions("rep1@hier.test"))
			# Sales Manager has no filter (sees everything)
			self.assertFalse(get_lead_permission_query_conditions("manager@hier.test"))
		finally:
			settings.enable_sales_hierarchy = 1
			settings.save(ignore_permissions=True)


def make_user(email, roles=None):
	if frappe.db.exists("User", email):
		return frappe.get_doc("User", email)
	u = frappe.get_doc(
		{
			"doctype": "User",
			"email": email,
			"first_name": email.split("@")[0],
			"send_welcome_email": 0,
		}
	).insert(ignore_permissions=True)
	for role in roles or []:
		u.add_roles(role)
	return u


def make_hierarchy_node(user, reports_to=None, is_group=0):
	existing = frappe.db.get_value("CRM Sales Hierarchy", {"user": user}, "name")
	if existing:
		return frappe.get_doc("CRM Sales Hierarchy", existing)
	return frappe.get_doc(
		{
			"doctype": "CRM Sales Hierarchy",
			"user": user,
			"reports_to": reports_to,
			"is_group": is_group,
		}
	).insert(ignore_permissions=True)


def make_lead(owner_email):
	doc = frappe.get_doc({"doctype": "CRM Lead", "lead_owner": owner_email, "first_name": "Test"})
	doc.flags.ignore_mandatory = True
	return doc.insert(ignore_permissions=True)


def make_deal(owner_email):
	doc = frappe.get_doc({"doctype": "CRM Deal", "deal_owner": owner_email, "organization": "Test Org"})
	doc.flags.ignore_mandatory = True
	doc.flags.ignore_links = True
	return doc.insert(ignore_permissions=True)


def assign_todo(doctype, docname, allocated_to, status="Open"):
	return frappe.get_doc(
		{
			"doctype": "ToDo",
			"reference_type": doctype,
			"reference_name": docname,
			"allocated_to": allocated_to,
			"status": status,
			"description": f"Test assignment to {allocated_to}",
		}
	).insert(ignore_permissions=True)
