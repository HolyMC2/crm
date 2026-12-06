"""Native assignment reads and removals require the actor's parent authority.

Native reverse Contact relationships expose only permitted Deal list data.

Native Deal relationships cannot lend their authority to Contact data.

Uses owning controllers, real User Permissions and Property Setters. Only
notification/transport effects are suppressed; no authority or query doubles.

CRM realtime publishers reach only the users who act on the event, never the site room.

Embedded permission subqueries keep hostile filter values inert.

Native Desk title sidecar must not bypass target record or field permissions.

CRM Lead.organization is Data. These cases use the owning CRM Deal.organization
Link and actual Organization records, never an invented Lead relationship.
"""

import copy
from unittest.mock import patch

import frappe
from frappe.custom.doctype.property_setter.property_setter import make_property_setter
from frappe.desk.form import load
from frappe.model import get_permitted_fields
from frappe.tests import IntegrationTestCase
from frappe.utils import CallbackManager

from crm.api.contact import get_linked_deals
from crm.api.doc import get_assigned_users, remove_assignments
from crm.api.event import _send_system_notification
from crm.fcrm.doctype.crm_deal.api import get_deal_contacts
from crm.fcrm.doctype.erpnext_crm_settings.erpnext_crm_settings import publish_customer_created
from crm.integrations.exotel.handler import publish_exotel_call
from crm.permissions import activity_history
from crm.tests.test_offers import OfferFixture
from crm.utils.query import subquery_sql


class TestAssignedUsersScope(OfferFixture, IntegrationTestCase):
	def setUp(self):
		super().setUp()
		self.previous_user = frappe.session.user
		frappe.set_user("Administrator")
		self.point = "assignment_scope_" + frappe.generate_hash(length=8)
		frappe.db.savepoint(self.point)
		self.callbacks = {
			name: getattr(frappe.db, name)
			for name in ("before_commit", "after_commit", "before_rollback", "after_rollback")
		}
		self.had_realtime = hasattr(frappe.local, "_realtime_log")
		self.realtime = getattr(frappe.local, "_realtime_log", None)
		for name in self.callbacks:
			setattr(frappe.db, name, CallbackManager())
		if self.had_realtime:
			del frappe.local._realtime_log
		self.addCleanup(self.restore_fixture)
		for method in ("enqueue", "sendmail", "publish_realtime"):
			self.enterContext(patch("frappe." + method))
		self.enterContext(
			patch("requests.sessions.Session.request", side_effect=AssertionError("No transport"))
		)
		self.make_fixture()
		frappe.db.set_single_value("FCRM Settings", "enable_sales_hierarchy", 0)
		self.assertIn(self.user, [row.allocated_to for row in self.assignments()])

	def restore_fixture(self):
		frappe.set_user("Administrator")
		try:
			try:
				frappe.db.before_rollback.run()
			finally:
				frappe.db.rollback(save_point=self.point)
		finally:
			try:
				frappe.db.after_rollback.run()
				if getattr(self, "user", None):
					frappe.clear_cache(user=self.user)
				frappe.clear_document_cache("FCRM Settings", "FCRM Settings")
			finally:
				for name, callbacks in self.callbacks.items():
					setattr(frappe.db, name, callbacks)
				if hasattr(frappe.local, "_realtime_log"):
					del frappe.local._realtime_log
				if self.had_realtime:
					frappe.local._realtime_log = self.realtime
				frappe.set_user(self.previous_user)

	def restrict_to_own_deal(self):
		frappe.set_user("Administrator")
		frappe.get_doc(
			{
				"doctype": "User Permission",
				"user": self.user,
				"allow": "CRM Deal",
				"for_value": self.deal.name,
				"apply_to_all_doctypes": 0,
				"applicable_for": "CRM Deal",
			}
		).insert()
		frappe.clear_cache(user=self.user)
		frappe.set_user(self.user)
		self.assertTrue(frappe.has_permission("CRM Deal", "read", self.deal.name))
		self.assertFalse(frappe.has_permission("CRM Deal", "read", self.other.name))
		self.assertEqual(frappe.get_list("CRM Deal", filters={"name": self.other.name}), [])

	def assignments(self, name=None):
		return frappe.get_all(
			"ToDo",
			filters={"reference_type": "CRM Deal", "reference_name": name or self.deal.name},
			fields=["name", "allocated_to", "status", "modified"],
			order_by="name",
		)

	def close_assignments(self):
		frappe.set_user("Administrator")
		for row in self.assignments():
			doc = frappe.get_doc("ToDo", row.name)
			doc.status = "Closed"
			doc.save()

	def test_readable_parent_preserves_native_assignees_without_writes(self):
		self.restrict_to_own_deal()
		before = self.assignments()
		self.assertEqual(get_assigned_users("CRM Deal", self.deal.name), [self.user])
		self.assertEqual(self.assignments(), before)
		self.assertEqual(frappe.session.user, self.user)

	def test_denied_parent_cannot_expose_assignee_identity_or_count(self):
		self.restrict_to_own_deal()
		with self.assertRaises(frappe.PermissionError):
			get_assigned_users("CRM Deal", self.other.name)

	def test_default_assignee_does_not_bypass_parent_denial(self):
		self.restrict_to_own_deal()
		with self.assertRaises(frappe.PermissionError):
			get_assigned_users("CRM Deal", self.other.name, default_assigned_to=self.user)

	def test_closed_and_cancelled_assignments_are_not_returned(self):
		self.close_assignments()
		frappe.get_doc(
			{
				"doctype": "ToDo",
				"description": "Fictional cancelled assignment",
				"allocated_to": self.user,
				"reference_type": "CRM Deal",
				"reference_name": self.deal.name,
				"status": "Cancelled",
			}
		).insert()
		self.restrict_to_own_deal()
		self.assertEqual(get_assigned_users("CRM Deal", self.deal.name), [])

	def test_default_is_used_only_for_readable_parent_without_active_assignments(self):
		self.close_assignments()
		self.restrict_to_own_deal()
		self.assertEqual(
			get_assigned_users("CRM Deal", self.deal.name, default_assigned_to=self.user), [self.user]
		)

	def test_active_assignment_takes_precedence_over_default(self):
		self.restrict_to_own_deal()
		self.assertEqual(
			get_assigned_users("CRM Deal", self.deal.name, default_assigned_to="Administrator"),
			[self.user],
		)

	def test_missing_parent_cannot_return_a_default_identity(self):
		with self.assertRaises(frappe.DoesNotExistError):
			get_assigned_users("CRM Deal", "assignment-scope-missing-" + self.key, self.user)

	def test_singleton_read_does_not_require_an_ordinary_list_table(self):
		self.assertEqual(get_assigned_users("FCRM Settings", "FCRM Settings"), [])

	def test_internal_notification_lookup_is_not_a_whitelisted_bypass(self):
		from crm.api import doc as document_api
		from crm.api.whatsapp import get_assigned_users as notification_assignments

		internal = getattr(document_api, "_assigned_users_for_document", None)
		self.assertIsNotNone(internal)
		self.assertIs(notification_assignments, internal)
		self.assertNotIn(internal, frappe.whitelisted)
		self.assertEqual(notification_assignments("CRM Deal", self.deal.name), [self.user])
		with self.assertRaises(frappe.PermissionError):
			frappe.is_whitelisted(internal)

	def test_removal_cannot_bypass_denied_parent_with_client_flag(self):
		before = self.assignments(self.other.name)
		self.assertTrue(before)
		parent_before = frappe.get_doc("CRM Deal", self.other.name).as_dict()
		self.restrict_to_own_deal()
		with self.assertRaises(frappe.PermissionError):
			remove_assignments("CRM Deal", self.other.name, ["Administrator"], ignore_permissions=True)
		self.assertEqual(self.assignments(self.other.name), before)
		self.assertEqual(frappe.get_doc("CRM Deal", self.other.name).as_dict(), parent_before)
		self.assertEqual(frappe.session.user, self.user)

	def test_read_only_share_cannot_remove_parent_assignment(self):
		from frappe.share import add_docshare

		add_docshare("CRM Deal", self.other.name, user=self.user, read=1, write=0)
		frappe.clear_cache(user=self.user)
		before = self.assignments(self.other.name)
		self.assertTrue(before)
		parent_before = frappe.get_doc("CRM Deal", self.other.name).as_dict()
		frappe.set_user(self.user)
		self.assertTrue(frappe.has_permission("CRM Deal", "read", self.other.name))
		self.assertFalse(frappe.has_permission("CRM Deal", "write", self.other.name))
		with self.assertRaises(frappe.PermissionError):
			remove_assignments("CRM Deal", self.other.name, ["Administrator"])
		self.assertEqual(self.assignments(self.other.name), before)
		self.assertEqual(frappe.get_doc("CRM Deal", self.other.name).as_dict(), parent_before)
		self.assertEqual(frappe.session.user, self.user)

	def test_writable_parent_keeps_native_assignment_cancellation(self):
		self.restrict_to_own_deal()
		self.assertTrue(frappe.has_permission("CRM Deal", "write", self.deal.name))
		before = self.assignments()
		remove_assignments("CRM Deal", self.deal.name, [self.user])
		after = self.assignments()
		self.assertEqual([row.name for row in after], [row.name for row in before])
		self.assertTrue(all(row.status == "Cancelled" for row in after))
		self.assertEqual(get_assigned_users("CRM Deal", self.deal.name), [])
		self.assertEqual(frappe.session.user, self.user)


class TestContactLinkedDealsScope(OfferFixture, IntegrationTestCase):
	columns = frozenset(
		{
			"name",
			"organization",
			"currency",
			"deal_value",
			"status",
			"email",
			"mobile_no",
			"deal_owner",
			"modified",
		}
	)

	def setUp(self):
		super().setUp()
		self.previous_user = frappe.session.user
		frappe.set_user("Administrator")
		self.point = "contact_deals_" + frappe.generate_hash(length=8)
		frappe.db.savepoint(self.point)
		self.callbacks = {
			name: getattr(frappe.db, name)
			for name in ("before_commit", "after_commit", "before_rollback", "after_rollback")
		}
		self.had_realtime = hasattr(frappe.local, "_realtime_log")
		self.realtime = getattr(frappe.local, "_realtime_log", None)
		for name in self.callbacks:
			setattr(frappe.db, name, CallbackManager())
		if self.had_realtime:
			del frappe.local._realtime_log
		self.addCleanup(self.restore_fixture)
		for method in ("enqueue", "sendmail", "publish_realtime"):
			self.enterContext(patch("frappe." + method))
		self.enterContext(
			patch("requests.sessions.Session.request", side_effect=AssertionError("No transport"))
		)
		self.make_fixture()
		frappe.db.set_single_value("FCRM Settings", "enable_sales_hierarchy", 0)
		self.manager = f"linked-deals-manager-{self.key}@example.invalid"
		frappe.get_doc(
			{
				"doctype": "User",
				"email": self.manager,
				"first_name": "Linked deals manager",
				"send_welcome_email": 0,
				"roles": [{"role": "Sales Manager"}],
			}
		).insert()
		self.contact = self.make_contact("linked")
		self.other_contact = self.make_contact("unrelated")
		self.organization = frappe.get_doc(
			{
				"doctype": "CRM Organization",
				"organization_name": "Linked organization " + self.key,
				"currency": "USD",
			}
		).insert()
		for deal in (self.deal, self.other):
			deal.organization = self.organization.name
			deal.next_step = "Outside DTO private detail " + deal.name
			deal.deal_value = 125
			self.attach(deal, self.contact)
			deal.save()
			deal.reload()
			self.assertEqual(deal.email, self.contact.email_id)
		self.deals = [self.deal, self.other]
		self.before = self.stored_values()

	def restore_fixture(self):
		frappe.set_user("Administrator")
		try:
			try:
				frappe.db.before_rollback.run()
			finally:
				frappe.db.rollback(save_point=self.point)
		finally:
			try:
				frappe.db.after_rollback.run()
				for doctype in ("CRM Deal", "CRM Contacts", "Contact", "CRM Organization", "User"):
					frappe.clear_cache(doctype=doctype)
					frappe.cache.delete_keys(f"masked_fields::{doctype}::*")
				for user in (getattr(self, "user", None), getattr(self, "manager", None)):
					if user:
						frappe.clear_cache(user=user)
				frappe.clear_document_cache("FCRM Settings", "FCRM Settings")
			finally:
				for name, callbacks in self.callbacks.items():
					setattr(frappe.db, name, callbacks)
				if hasattr(frappe.local, "_realtime_log"):
					del frappe.local._realtime_log
				if self.had_realtime:
					frappe.local._realtime_log = self.realtime
				frappe.set_user(self.previous_user)

	def make_contact(self, suffix):
		return (
			frappe.get_doc(
				{
					"doctype": "Contact",
					"first_name": f"Contact {suffix} {self.key}",
					"email_ids": [{"email_id": f"{suffix}-{self.key}@example.invalid", "is_primary": 1}],
					"phone_nos": [{"phone": "+12025550123", "is_primary_mobile_no": 1}],
				}
			)
			.insert(set_name=f"reverse-contact-{self.key}-{suffix}")
			.reload()
		)

	def attach(self, deal, contact, *, is_primary=1):
		deal.append(
			"contacts",
			{
				"contact": contact.name,
				"full_name": contact.full_name,
				"email": contact.email_id,
				"mobile_no": contact.mobile_no,
				"is_primary": is_primary,
			},
		)

	def stored_values(self):
		names = [deal.name for deal in self.deals]
		return {
			"deals": frappe.get_all(
				"CRM Deal",
				filters={"name": ["in", names]},
				fields=sorted(self.columns | {"next_step"}),
				order_by="name",
			),
			"relationships": frappe.get_all(
				"CRM Contacts",
				filters={"parent": ["in", names]},
				fields=["name", "parent", "parenttype", "parentfield", "contact", "is_primary", "modified"],
				order_by="name",
			),
			"contact": frappe.db.get_value(
				"Contact",
				self.contact.name,
				["name", "full_name", "email_id", "mobile_no", "modified"],
				as_dict=True,
			),
		}

	def read(self, user=None):
		frappe.set_user(user or self.user)
		frappe.db.value_cache.clear()
		self.assertTrue(frappe.has_permission("Contact", "read", self.contact.name))
		self.assertEqual(
			frappe.get_list("Contact", filters={"name": self.contact.name}, pluck="name"), [self.contact.name]
		)
		result = get_linked_deals(self.contact.name)
		self.assertEqual(frappe.session.user, user or self.user)
		self.assertEqual(self.stored_values(), self.before)
		return result

	def expected(self, *deals):
		return [{key: deal.get(key) for key in self.columns} for deal in sorted(deals, key=lambda d: d.name)]

	def protect(self, doctype, field, prop, value):
		frappe.set_user("Administrator")
		make_property_setter(
			doctype, field, prop, value, {"mask": "Check", "permlevel": "Int", "fieldtype": "Data"}[prop]
		)
		frappe.clear_cache(doctype=doctype)
		frappe.cache.delete_keys(f"masked_fields::{doctype}::*")
		self.assertEqual(str(frappe.get_meta(doctype, cached=False).get_field(field).get(prop)), str(value))

	def restrict(self, doctype, allowed, *, user=None):
		frappe.set_user("Administrator")
		frappe.get_doc(
			{
				"doctype": "User Permission",
				"user": user or self.user,
				"allow": doctype,
				"for_value": allowed,
				"apply_to_all_doctypes": 0,
				"applicable_for": doctype,
			}
		).insert()
		frappe.clear_cache(user=user or self.user)
		frappe.set_user(user or self.user)

	def test_owner_gets_only_owned_deal_and_exact_list_dto(self):
		result = self.read()
		self.assertTrue(frappe.has_permission("CRM Deal", "read", self.deal.name))
		self.assertEqual(result, self.expected(self.deal))
		self.assertEqual(set(result[0]), self.columns)
		self.assertNotIn(self.deal.next_step, frappe.as_json(result))
		self.assertNotIn("contacts", result[0])

	def test_sales_manager_gets_both_permitted_deals(self):
		result = self.read(self.manager)
		for deal in self.deals:
			self.assertTrue(frappe.has_permission("CRM Deal", "read", deal.name))
		self.assertEqual(result, self.expected(*self.deals))

	def test_denied_contact_cannot_return_deal_identity_or_count(self):
		self.restrict("Contact", self.other_contact.name)
		self.assertFalse(frappe.has_permission("Contact", "read", self.contact.name))
		self.assertEqual(frappe.get_list("Contact", filters={"name": self.contact.name}), [])
		with self.assertRaises(frappe.PermissionError):
			get_linked_deals(self.contact.name)

	def test_readable_contact_does_not_admit_foreign_deal(self):
		frappe.set_user(self.user)
		self.assertFalse(frappe.has_permission("CRM Deal", "read", self.other.name))
		self.assertEqual(frappe.get_list("CRM Deal", filters={"name": self.other.name}), [])
		result = self.read()
		self.assertEqual(result, self.expected(self.deal))
		self.assertNotIn(self.other.name, frappe.as_json(result))
		self.assertNotIn(self.other.next_step, frappe.as_json(result))

	def test_no_permitted_linked_deal_returns_empty_without_hidden_count(self):
		self.deal.contacts = []
		self.deal.save()
		self.before = self.stored_values()
		frappe.set_user(self.user)
		self.assertFalse(frappe.has_permission("CRM Deal", "read", self.other.name))
		self.assertEqual(frappe.get_list("CRM Deal", filters={"name": self.other.name}), [])
		self.assertEqual(self.read(), [])

	def test_masked_relationship_table_hides_edges(self):
		self.assertEqual(self.read(), self.expected(self.deal))
		self.protect("CRM Deal", "contacts", "mask", 1)
		self.assertEqual(self.read(), [])

	def test_relationship_table_permlevel_hides_edges(self):
		self.protect("CRM Deal", "contacts", "permlevel", 9)
		self.assertEqual(self.read(), [])

	def test_masked_child_contact_link_hides_deal_identity_and_count(self):
		self.protect("CRM Contacts", "contact", "mask", 1)
		self.assertEqual(self.read(), [])

	def test_child_contact_link_permlevel_hides_deal_identity_and_count(self):
		self.protect("CRM Contacts", "contact", "permlevel", 9)
		self.assertEqual(self.read(), [])

	def test_primary_marker_permission_does_not_hide_an_admitted_edge(self):
		self.protect("CRM Contacts", "is_primary", "mask", 1)
		self.assertEqual(self.read(), self.expected(self.deal))

	def test_masked_deal_scalars_are_null_and_extra_document_fields_never_escape(self):
		self.assertEqual(self.read(), self.expected(self.deal))
		protected = ("organization", "currency", "deal_value", "status", "email", "mobile_no", "deal_owner")
		for field in protected:
			self.protect("CRM Deal", field, "mask", 1)
		result = self.read()
		self.assertEqual(result, [{**self.expected(self.deal)[0], **dict.fromkeys(protected)}])
		self.assertEqual(set(result[0]), self.columns)
		self.assertNotIn(self.deal.next_step, frappe.as_json(result))

	def test_deal_scalar_permlevels_are_respected(self):
		protected = ("organization", "currency", "deal_value", "status", "email", "mobile_no", "deal_owner")
		for field in protected:
			self.protect("CRM Deal", field, "permlevel", 9)
		frappe.set_user(self.user)
		self.assertNotIn("email", get_permitted_fields("CRM Deal", permission_type="read"))
		self.assertEqual(self.read(), [{**self.expected(self.deal)[0], **dict.fromkeys(protected)}])

	def test_password_projection_is_excluded_for_administrator(self):
		self.protect("CRM Deal", "email", "fieldtype", "Password")
		self.assertEqual(
			self.read("Administrator"), [{**row, "email": None} for row in self.expected(*self.deals)]
		)

	def test_other_contact_relationship_is_not_returned(self):
		self.other.contacts = []
		self.attach(self.other, self.other_contact)
		self.other.save()
		self.before = self.stored_values()
		self.assertEqual(self.read(self.manager), self.expected(self.deal))

	def test_other_parentfield_does_not_create_a_contact_relationship(self):
		row = self.other.contacts[0]
		# Deliberately malformed fixture edge, after normal owning creation.
		row.db_set("parentfield", "unrelated_contacts")
		self.before = self.stored_values()
		result = self.read(self.manager)
		self.assertEqual(result, self.expected(self.deal))
		self.assertNotIn(self.other.name, frappe.as_json(result))
		self.assertEqual(frappe.db.get_value("CRM Contacts", row.name, "parentfield"), "unrelated_contacts")

	def test_duplicate_relationship_rows_do_not_duplicate_a_deal(self):
		self.attach(self.deal, self.contact, is_primary=0)
		self.deal.save()
		self.deal.reload()
		self.assertEqual(len(self.deal.contacts), 2)
		self.before = self.stored_values()
		self.assertEqual(self.read(), self.expected(self.deal))

	def test_readable_link_keeps_native_id_without_enriching_a_denied_target(self):
		allowed = frappe.get_doc(
			{
				"doctype": "CRM Organization",
				"organization_name": "Other organization " + self.key,
				"currency": "USD",
			}
		).insert()
		self.restrict("CRM Organization", allowed.name)
		self.assertFalse(frappe.has_permission("CRM Organization", "read", self.organization.name))
		self.assertEqual(frappe.get_list("CRM Organization", filters={"name": self.organization.name}), [])
		self.assertIn("organization", get_permitted_fields("CRM Deal", permission_type="read"))
		result = self.read()
		self.assertEqual(result, self.expected(self.deal))
		self.assertEqual(result[0]["organization"], self.organization.name)
		self.assertEqual(set(result[0]), self.columns)

	def test_authorized_deals_beyond_native_default_page_size_are_retained(self):
		for _ in range(21):
			deal = frappe.copy_doc(self.deal)
			deal.contacts = []
			self.attach(deal, self.contact)
			deal.insert()
			self.deals.append(deal.reload())
		self.before = self.stored_values()
		self.assertEqual(len(self.deals), 23)
		self.assertEqual(self.read(self.manager), self.expected(*self.deals))


class TestDealContactsScope(OfferFixture, IntegrationTestCase):
	def setUp(self):
		super().setUp()
		self.previous_user = frappe.session.user
		frappe.set_user("Administrator")
		self.point = "deal_contacts_" + frappe.generate_hash(length=8)
		frappe.db.savepoint(self.point)
		self.callbacks = {
			name: getattr(frappe.db, name)
			for name in ("before_commit", "after_commit", "before_rollback", "after_rollback")
		}
		self.had_realtime = hasattr(frappe.local, "_realtime_log")
		self.realtime = getattr(frappe.local, "_realtime_log", None)
		for name in self.callbacks:
			setattr(frappe.db, name, CallbackManager())
		if self.had_realtime:
			del frappe.local._realtime_log
		self.addCleanup(self.restore_fixture)
		for method in ("enqueue", "sendmail", "publish_realtime"):
			self.enterContext(patch("frappe." + method))
		self.enterContext(
			patch("requests.sessions.Session.request", side_effect=AssertionError("No transport"))
		)
		self.make_fixture()
		frappe.db.set_single_value("FCRM Settings", "enable_sales_hierarchy", 0)
		self.manager = f"contact-manager-{self.key}@example.invalid"
		frappe.get_doc(
			{
				"doctype": "User",
				"email": self.manager,
				"first_name": "Contact manager",
				"send_welcome_email": 0,
				"roles": [{"role": "Sales Manager"}],
			}
		).insert()
		self.contacts = [self.make_contact(index) for index in range(2)]
		for index, contact in enumerate(self.contacts):
			self.attach(self.deal, contact, is_primary=int(index == 0))
		self.deal.save()
		self.deal.reload()
		self.assertEqual([row.is_primary for row in self.deal.contacts], [1, 0])
		# These independently stored copies must never reconstruct denied target
		# values or a withheld relationship primary marker.
		self.assertEqual(self.deal.contacts[0].email, self.contacts[0].email_id)
		self.assertEqual(self.deal.email, self.contacts[0].email_id)
		self.before = self.stored_values()

	def restore_fixture(self):
		frappe.set_user("Administrator")
		try:
			try:
				frappe.db.before_rollback.run()
			finally:
				frappe.db.rollback(save_point=self.point)
		finally:
			try:
				frappe.db.after_rollback.run()
				for doctype in ("CRM Deal", "CRM Contacts", "Contact", "User"):
					frappe.clear_cache(doctype=doctype)
					frappe.cache.delete_keys(f"masked_fields::{doctype}::*")
				for user in (getattr(self, "user", None), getattr(self, "manager", None)):
					if user:
						frappe.clear_cache(user=user)
				frappe.clear_document_cache("FCRM Settings", "FCRM Settings")
			finally:
				for name, callbacks in self.callbacks.items():
					setattr(frappe.db, name, callbacks)
				if hasattr(frappe.local, "_realtime_log"):
					del frappe.local._realtime_log
				if self.had_realtime:
					frappe.local._realtime_log = self.realtime
				frappe.set_user(self.previous_user)

	def make_contact(self, index):
		contact = frappe.get_doc(
			{
				"doctype": "Contact",
				"first_name": f"Private contact {self.key} {index}",
				"image": f"/files/private-contact-{self.key}-{index}.png",
				"email_ids": [{"email_id": f"person-{self.key}-{index}@example.invalid", "is_primary": 1}],
				"phone_nos": [
					{"phone": f"+1202555{index:04}", "is_primary_mobile_no": 1, "is_primary_phone": 1}
				],
			}
		).insert(set_name=f"contact-scope-{self.key}-{index}")
		contact.reload()
		self.assertTrue(contact.full_name)
		self.assertTrue(contact.email_id)
		self.assertTrue(contact.mobile_no)
		return contact

	def attach(self, deal, contact, *, is_primary=0):
		deal.append(
			"contacts",
			{
				"contact": contact.name,
				"full_name": contact.full_name,
				"email": contact.email_id,
				"mobile_no": contact.mobile_no,
				"is_primary": is_primary,
			},
		)

	def stored_values(self):
		return {
			"contacts": frappe.get_all(
				"Contact",
				filters={"name": ["in", [contact.name for contact in self.contacts]]},
				fields=["name", "full_name", "image", "email_id", "mobile_no", "modified"],
				order_by="name",
			),
			"relationships": frappe.get_all(
				"CRM Contacts",
				filters={"parenttype": "CRM Deal", "parent": self.deal.name, "parentfield": "contacts"},
				fields=["name", "contact", "full_name", "email", "mobile_no", "is_primary", "modified"],
				order_by="idx",
			),
		}

	def read(self, user=None):
		frappe.set_user(user or self.user)
		frappe.db.value_cache.clear()
		self.assertTrue(frappe.has_permission("CRM Deal", "read", self.deal.name))
		self.assertEqual(
			frappe.get_list("CRM Deal", filters={"name": self.deal.name}, pluck="name"), [self.deal.name]
		)
		result = get_deal_contacts(self.deal.name)
		self.assertEqual(frappe.session.user, user or self.user)
		self.assertEqual(self.stored_values(), self.before, "Reading must not rewrite stored identities")
		return result

	def expected(self):
		return [
			{
				"name": contact.name,
				"image": contact.image,
				"full_name": contact.full_name,
				"email": contact.email_id,
				"mobile_no": contact.mobile_no,
				"is_primary": int(index == 0),
			}
			for index, contact in enumerate(self.contacts)
		]

	def protect(self, doctype, field, prop, value):
		frappe.set_user("Administrator")
		make_property_setter(
			doctype, field, prop, value, {"mask": "Check", "permlevel": "Int", "fieldtype": "Data"}[prop]
		)
		frappe.clear_cache(doctype=doctype)
		frappe.cache.delete_keys(f"masked_fields::{doctype}::*")
		meta = frappe.get_meta(doctype, cached=False)
		self.assertEqual(str(meta.get_field(field).get(prop)), str(value))

	def restrict(self, doctype, allowed, user=None):
		frappe.set_user("Administrator")
		frappe.get_doc(
			{
				"doctype": "User Permission",
				"user": user or self.user,
				"allow": doctype,
				"for_value": allowed,
				"apply_to_all_doctypes": 0,
				"applicable_for": doctype,
			}
		).insert()
		frappe.clear_cache(user=user or self.user)
		frappe.set_user(user or self.user)

	def test_owner_keeps_readable_contact_values_and_primary_marker(self):
		self.assertEqual(self.read(), self.expected())

	def test_sales_manager_keeps_readable_contact_values(self):
		self.assertEqual(self.read(self.manager), self.expected())

	def test_denied_deal_cannot_expose_contact_identity_or_count(self):
		# The owner's Deal is automatically shared by its normal controller.
		# Restrict the unshared Administrator-owned record instead of pretending
		# a User Permission revokes an existing native share.
		self.attach(self.other, self.contacts[0], is_primary=1)
		self.other.save()
		self.restrict("CRM Deal", self.deal.name)
		self.assertFalse(frappe.has_permission("CRM Deal", "read", self.other.name))
		self.assertEqual(frappe.get_list("CRM Deal", filters={"name": self.other.name}), [])
		with self.assertRaises(frappe.PermissionError):
			get_deal_contacts(self.other.name)

	def test_readable_deal_does_not_admit_out_of_scope_contact(self):
		self.restrict("Contact", self.contacts[0].name)
		denied = self.contacts[1]
		self.assertFalse(frappe.has_permission("Contact", "read", denied.name))
		self.assertEqual(frappe.get_list("Contact", filters={"name": denied.name}), [])
		result = self.read()
		self.assertEqual(result, self.expected()[:1])
		for value in (denied.name, denied.full_name, denied.email_id, denied.mobile_no, denied.image):
			self.assertNotIn(value, frappe.as_json(result))

	def test_no_readable_contacts_means_empty_result_without_hidden_count(self):
		allowed_elsewhere = self.make_contact(9)
		self.restrict("Contact", allowed_elsewhere.name)
		for contact in self.contacts:
			self.assertFalse(frappe.has_permission("Contact", "read", contact.name))
		self.assertEqual(
			frappe.get_list("Contact", filters={"name": ["in", [c.name for c in self.contacts]]}), []
		)
		self.assertEqual(self.read(), [])

	def test_masked_relationship_table_hides_all_rows(self):
		self.assertEqual(self.read(), self.expected())
		self.protect("CRM Deal", "contacts", "mask", 1)
		self.assertEqual(self.read(), [])

	def test_relationship_table_permlevel_hides_all_rows(self):
		self.protect("CRM Deal", "contacts", "permlevel", 9)
		self.assertEqual(self.read(), [])

	def test_masked_child_contact_link_hides_identity_and_count(self):
		self.protect("CRM Contacts", "contact", "mask", 1)
		self.assertEqual(self.read(), [])

	def test_child_contact_link_permlevel_hides_identity_and_count(self):
		self.protect("CRM Contacts", "contact", "permlevel", 9)
		self.assertEqual(self.read(), [])

	def test_masked_primary_marker_is_not_reconstructed_from_deal(self):
		self.protect("CRM Contacts", "is_primary", "mask", 1)
		self.assertEqual(self.read(), [{**row, "is_primary": None} for row in self.expected()])

	def test_primary_marker_permlevel_preserves_readable_contacts(self):
		self.protect("CRM Contacts", "is_primary", "permlevel", 9)
		self.assertEqual(self.read(), [{**row, "is_primary": None} for row in self.expected()])

	def test_masked_contact_values_are_not_reconstructed_from_relationship_copies(self):
		self.assertEqual(self.read(), self.expected())
		for field in ("full_name", "email_id", "mobile_no", "image"):
			self.protect("Contact", field, "mask", 1)
		self.assertEqual(
			self.read(),
			[
				{**row, "full_name": None, "email": None, "mobile_no": None, "image": None}
				for row in self.expected()
			],
		)

	def test_contact_permlevels_project_only_admitted_values(self):
		for field in ("full_name", "email_id", "mobile_no", "image"):
			self.protect("Contact", field, "permlevel", 9)
		frappe.set_user(self.user)
		self.assertNotIn("email_id", get_permitted_fields("Contact", permission_type="read"))
		self.assertEqual(
			self.read(),
			[
				{**row, "full_name": None, "email": None, "mobile_no": None, "image": None}
				for row in self.expected()
			],
		)

	def test_password_projection_is_excluded_even_for_administrator(self):
		# A designated image field must remain Attach Image. Remove that native
		# designation before exercising the Password projection boundary.
		frappe.set_user("Administrator")
		make_property_setter("Contact", None, "image_field", "", "Data", for_doctype=True)
		frappe.clear_cache(doctype="Contact")
		self.assertFalse(frappe.get_meta("Contact", cached=False).image_field)
		self.protect("Contact", "image", "fieldtype", "Password")
		self.assertEqual(self.read("Administrator"), [{**row, "image": None} for row in self.expected()])

	def test_other_deal_relationship_cannot_appear_in_result(self):
		other_contact = self.make_contact(8)
		self.attach(self.other, other_contact, is_primary=1)
		self.other.save()
		self.assertEqual(self.read(), self.expected())

	def test_other_parentfield_cannot_lend_its_contact_to_the_deal_contacts_table(self):
		unrelated = self.make_contact(8)
		self.attach(self.deal, unrelated)
		self.deal.save()
		row = self.deal.contacts[-1]
		# Deliberate fixture-only malformed relationship: owning controllers
		# created the row first. No schema or permission bypass is introduced.
		row.db_set("parentfield", "unrelated_contacts")
		self.assertEqual((row.parenttype, row.parent), ("CRM Deal", self.deal.name))
		self.before = self.stored_values()
		result = self.read()
		self.assertEqual(result, self.expected())
		for value in (unrelated.name, unrelated.full_name, unrelated.email_id, unrelated.mobile_no):
			self.assertNotIn(value, frappe.as_json(result))
		self.assertEqual(frappe.db.get_value("CRM Contacts", row.name, "parentfield"), "unrelated_contacts")

	def test_native_default_page_size_does_not_drop_authorized_contacts(self):
		for index in range(2, 23):
			contact = self.make_contact(index)
			self.contacts.append(contact)
			self.attach(self.deal, contact)
		self.deal.save()
		self.before = self.stored_values()
		self.assertEqual(len(self.contacts), 23)
		self.assertEqual(self.read(), self.expected())


AGENT = "rt-scope-agent@example.com"

CALLER = "rt-scope-caller@example.com"

DIALED = "rt-scope-dialed@example.com"

BYSTANDER = "rt-scope-bystander@example.com"

DISABLED = "rt-scope-disabled@example.com"


class Recorder:
	"""Stands in for frappe.publish_realtime and records every call."""

	def __init__(self):
		self.calls = []

	def __call__(self, event, message=None, room=None, user=None, after_commit=False, **kwargs):
		self.calls.append(
			frappe._dict(event=event, message=message, room=room, user=user, after_commit=after_commit)
		)

	@property
	def users(self):
		return [call.user for call in self.calls]


def _ensure_user(email, enabled=1):
	if not frappe.db.exists("User", email):
		frappe.get_doc(
			{
				"doctype": "User",
				"email": email,
				"first_name": email.split("@")[0],
				"send_welcome_email": 0,
				"enabled": enabled,
			}
		).insert(ignore_permissions=True)
	frappe.db.set_value("User", email, "enabled", enabled)


class TestRealtimeScope(IntegrationTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		for email in (AGENT, CALLER, DIALED, BYSTANDER):
			_ensure_user(email)
		_ensure_user(DISABLED, enabled=0)

	def assertScoped(self, recorder, event):
		for call in recorder.calls:
			self.assertEqual(call.event, event)
			self.assertTrue(call.user, "published without a user scope")
			self.assertEqual(call.room, f"user:{call.user}")
			self.assertNotIn(call.room, (None, "", "all"))
		self.assertNotIn(BYSTANDER, recorder.users)

	# exotel_call

	def test_exotel_call_reaches_only_the_handling_agents(self):
		call_sid = "rt-scope-call-0001"
		frappe.get_doc(
			{
				"doctype": "CRM Call Log",
				"id": call_sid,
				"type": "Outgoing",
				"status": "Ringing",
				"from": "5200000001",
				"to": "5200000002",
				"telephony_medium": "Exotel",
				"caller": CALLER,
			}
		).insert(ignore_permissions=True)
		if not frappe.db.exists("CRM Telephony Agent", DIALED):
			frappe.get_doc(
				{"doctype": "CRM Telephony Agent", "user": DIALED, "mobile_no": "5200000999"}
			).insert(ignore_permissions=True)
		else:
			frappe.db.set_value("CRM Telephony Agent", DIALED, "mobile_no", "5200000999")

		payload = {
			"CallSid": call_sid,
			"AgentEmail": AGENT,
			"DialWhomNumber": "5200000999",
			"CallFrom": "5200000001",
			"Status": "ringing",
		}
		recorder = Recorder()
		sent = publish_exotel_call(payload, publish=recorder)

		self.assertEqual(sorted(sent), sorted([AGENT, CALLER, DIALED]))
		self.assertEqual(sorted(recorder.users), sorted([AGENT, CALLER, DIALED]))
		self.assertScoped(recorder, "exotel_call")
		self.assertTrue(all(call.message == payload for call in recorder.calls))

	def test_exotel_call_without_a_resolvable_agent_publishes_nothing(self):
		recorder = Recorder()
		payload = {
			"CallSid": "rt-scope-no-such-call",
			"AgentEmail": "nobody-rt-scope@example.com",
			"DialWhomNumber": "5200000404",
			"Status": "ringing",
		}
		self.assertEqual(publish_exotel_call(payload, publish=recorder), [])
		self.assertEqual(publish_exotel_call({"AgentEmail": DISABLED}, publish=recorder), [])
		self.assertEqual(publish_exotel_call({}, publish=recorder), [])
		self.assertEqual(recorder.calls, [])

	# event_notification

	def test_event_notification_reaches_owner_and_user_participants(self):
		notification = {
			"event_name": "rt-scope-event",
			"subject": "Fictional reminder",
			"owner": AGENT,
			"event_participants": [CALLER, "outside-guest@example.org", DISABLED],
		}
		recorder = Recorder()
		sent = _send_system_notification(notification, publish=recorder)

		self.assertEqual(sent, [AGENT, CALLER])
		self.assertEqual(recorder.users, [AGENT, CALLER])
		self.assertScoped(recorder, "event_notification")
		self.assertTrue(all(call.message is notification for call in recorder.calls))

	def test_event_notification_without_user_recipients_publishes_nothing(self):
		recorder = Recorder()
		for notification in (
			{"event_name": "rt-scope-event", "owner": None, "event_participants": []},
			{"event_name": "rt-scope-event", "owner": "Guest", "event_participants": ["x@example.org"]},
			{"event_name": "rt-scope-event", "owner": DISABLED},
		):
			self.assertEqual(_send_system_notification(notification, publish=recorder), [])
		self.assertEqual(recorder.calls, [])

	# crm_customer_created

	def test_customer_created_reaches_the_acting_user_after_commit(self):
		recorder = Recorder()
		sent = publish_customer_created(
			"CRM-DEAL-RT-0001", "Fictional Customer", user=AGENT, publish=recorder
		)

		self.assertEqual(sent, [AGENT])
		self.assertEqual(recorder.users, [AGENT])
		self.assertScoped(recorder, "crm_customer_created")
		self.assertTrue(recorder.calls[0].after_commit)
		self.assertEqual(
			recorder.calls[0].message, {"crm_deal": "CRM-DEAL-RT-0001", "customer": "Fictional Customer"}
		)

	def test_customer_created_defaults_to_the_session_user(self):
		recorder = Recorder()
		previous = frappe.session.user
		frappe.set_user(CALLER)
		try:
			sent = publish_customer_created("CRM-DEAL-RT-0002", "Fictional Customer", publish=recorder)
		finally:
			frappe.set_user(previous)
		self.assertEqual(sent, [CALLER])
		self.assertScoped(recorder, "crm_customer_created")

	def test_customer_created_without_an_acting_user_publishes_nothing(self):
		recorder = Recorder()
		for user in ("Guest", DISABLED, "nobody-rt-scope@example.com"):
			self.assertEqual(
				publish_customer_created(
					"CRM-DEAL-RT-0003", "Fictional Customer", user=user, publish=recorder
				),
				[],
			)
		self.assertEqual(recorder.calls, [])


PAYLOADS = ("x\\' OR 1=1 OR name=\\'", "x\\' OR 1=1 -- ", "50% off", "back\\slash")


class TestSubquerySQL(IntegrationTestCase):
	def test_hostile_values_never_widen_the_embedded_scope(self):
		for payload in PAYLOADS:
			with self.subTest(payload=payload):
				query = frappe.qb.get_query(
					"User", fields=["name"], filters=[["name", "=", payload]], ignore_permissions=True
				)
				sql = subquery_sql(query)
				count = frappe.db.sql(f"SELECT COUNT(*) FROM `tabUser` WHERE name IN ({sql})", {})[0][0]
				self.assertEqual(count, 0)

	def test_matching_values_still_match(self):
		query = frappe.qb.get_query(
			"User", fields=["name"], filters=[["name", "=", "Administrator"]], ignore_permissions=True
		)
		sql = subquery_sql(query)
		self.assertEqual(
			frappe.db.sql(f"SELECT name FROM `tabUser` WHERE name IN ({sql})", {}, pluck=True),
			["Administrator"],
		)


class TestDeskLinkTitles(OfferFixture, IntegrationTestCase):
	def setUp(self):
		super().setUp()
		self.previous_user = frappe.session.user
		frappe.set_user("Administrator")
		self.point = "desk_titles_" + frappe.generate_hash(length=8)
		frappe.db.savepoint(self.point)
		self.callbacks = {
			name: getattr(frappe.db, name)
			for name in ("before_commit", "after_commit", "before_rollback", "after_rollback")
		}
		self.had_realtime = hasattr(frappe.local, "_realtime_log")
		self.realtime = getattr(frappe.local, "_realtime_log", None)
		for name in self.callbacks:
			setattr(frappe.db, name, CallbackManager())
		if self.had_realtime:
			del frappe.local._realtime_log
		self.addCleanup(self.restore_fixture)
		for method in ("enqueue", "sendmail", "publish_realtime"):
			self.enterContext(patch("frappe." + method))
		self.enterContext(
			patch("requests.sessions.Session.request", side_effect=AssertionError("No transport"))
		)
		self.make_fixture()
		for prop, value, fieldtype in (
			("autoname", "hash", "Data"),
			("title_field", "organization_name", "Data"),
			("show_title_field_in_link", 1, "Check"),
		):
			make_property_setter("CRM Organization", None, prop, value, fieldtype, for_doctype=True)
		frappe.clear_cache(doctype="CRM Organization")
		self.assert_title_metadata("CRM Organization", "organization_name")
		self.assertEqual(frappe.get_meta("CRM Organization").autoname, "hash")
		link = frappe.get_meta("CRM Deal", cached=False).get_field("organization")
		self.assertEqual((link.fieldtype, link.options), ("Link", "CRM Organization"))
		self.organization = self.make_organization("Private title " + self.key)
		self.deal.organization = self.organization.name
		self.deal.save()
		self.title_key = "CRM Organization::" + self.organization.name
		self.history_before = self.stored_history()

	def restore_fixture(self):
		frappe.set_user("Administrator")
		try:
			try:
				frappe.db.before_rollback.run()
			finally:
				frappe.db.rollback(save_point=self.point)
		finally:
			try:
				frappe.db.after_rollback.run()
				for doctype in ("CRM Deal", "CRM Organization", "Contact", "CRM Contacts", "User"):
					frappe.clear_cache(doctype=doctype)
				if getattr(self, "user", None):
					frappe.clear_cache(user=self.user)
				frappe.clear_document_cache("FCRM Settings", "FCRM Settings")
			finally:
				for name, callbacks in self.callbacks.items():
					setattr(frappe.db, name, callbacks)
				if hasattr(frappe.local, "_realtime_log"):
					del frappe.local._realtime_log
				if self.had_realtime:
					frappe.local._realtime_log = self.realtime
				frappe.set_user(self.previous_user)

	def assert_title_metadata(self, doctype, fieldname):
		meta = frappe.get_meta(doctype, cached=False)
		self.assertEqual(meta.title_field, fieldname)
		self.assertEqual(int(meta.show_title_field_in_link or 0), 1)
		self.assertIsNotNone(meta.get_field(fieldname))
		return meta

	def make_organization(self, title):
		# The identifier must not itself contain the confidential title. Native
		# insert(set_name=...) still runs the owning controller and validators.
		# Native field:organization_name naming synchronizes the title to the ID;
		# the real fixture Property Setter separates naming from the title field.
		name = "title-target-" + frappe.generate_hash(length=16)
		organization = frappe.get_doc(
			{"doctype": "CRM Organization", "organization_name": title, "currency": "USD"}
		).insert(set_name=name)
		self.assertEqual(organization.name, name)
		self.assertNotEqual(organization.name, title)
		self.assertEqual(organization.reload().organization_name, title)
		return organization

	def stored_history(self):
		return frappe.get_all(
			"Version",
			filters={"ref_doctype": "CRM Deal", "docname": self.deal.name},
			fields=["name", "data"],
			order_by="name",
		)

	def desk_load(self):
		frappe.set_user(self.user)
		# Each invocation represents a fresh Desk HTTP request. Do not let a
		# fixture's prior Administrator lookup supply a request-local DB value.
		frappe.db.value_cache.clear()
		with patch.dict(frappe.response, {"docs": []}, clear=True):
			load.getdoc("CRM Deal", self.deal.name)
			return copy.deepcopy(frappe.parse_json(frappe.as_json(dict(frappe.response))))

	def protect_title(self, prop, value):
		frappe.set_user("Administrator")
		make_property_setter(
			"CRM Organization", "organization_name", prop, value, "Check" if prop == "mask" else "Int"
		)
		frappe.clear_cache(doctype="CRM Organization")
		meta = self.assert_title_metadata("CRM Organization", "organization_name")
		self.assertEqual(int(meta.get_field("organization_name").get(prop) or 0), value)
		frappe.set_user(self.user)

	def assert_private_title_absent(self, result):
		self.assertNotIn(self.title_key, result.get("_link_titles", {}))
		self.assertNotIn(self.organization.organization_name, frappe.as_json(result))
		document = next(doc for doc in result["docs"] if doc["doctype"] == "CRM Deal")
		self.assertEqual(document["organization"], self.organization.name)
		frappe.set_user("Administrator")
		self.assertEqual(self.stored_history(), self.history_before)
		self.assertEqual(
			frappe.get_doc("CRM Organization", self.organization.name).organization_name,
			self.organization.organization_name,
		)
		self.assertEqual(frappe.get_doc("CRM Deal", self.deal.name).organization, self.organization.name)

	def test_permitted_title_survives_native_desk_response(self):
		result = self.desk_load()
		self.assertTrue(frappe.has_permission("CRM Organization", "read", self.organization.name))
		self.assertIn("organization_name", get_permitted_fields("CRM Organization", permission_type="read"))
		self.assertEqual(result["_link_titles"][self.title_key], self.organization.organization_name)
		frappe.set_user("Administrator")
		self.assertEqual(self.stored_history(), self.history_before)

	def test_title_permlevel_cannot_leak_through_native_link_titles(self):
		self.assertEqual(
			self.desk_load()["_link_titles"][self.title_key], self.organization.organization_name
		)
		self.protect_title("permlevel", 9)
		self.assertTrue(frappe.has_permission("CRM Organization", "read", self.organization.name))
		self.assertNotIn(
			"organization_name", get_permitted_fields("CRM Organization", permission_type="read")
		)
		self.assert_private_title_absent(self.desk_load())

	def test_masked_title_is_omitted_from_native_link_titles(self):
		self.assertEqual(
			self.desk_load()["_link_titles"][self.title_key], self.organization.organization_name
		)
		self.protect_title("mask", 1)
		self.assertIn(
			"organization_name",
			[field.fieldname for field in frappe.get_meta("CRM Organization").get_masked_fields()],
		)
		self.assert_private_title_absent(self.desk_load())

	def test_readable_deal_does_not_grant_private_organization_title(self):
		allowed = self.make_organization("Permitted alternative " + self.key)
		frappe.get_doc(
			{
				"doctype": "User Permission",
				"user": self.user,
				"allow": "CRM Organization",
				"for_value": allowed.name,
				"apply_to_all_doctypes": 0,
				"applicable_for": "CRM Organization",
			}
		).insert()
		frappe.clear_cache(user=self.user)
		frappe.set_user(self.user)
		self.assertTrue(frappe.has_permission("CRM Deal", "read", self.deal.name))
		self.assertTrue(frappe.has_permission("CRM Organization", "read", allowed.name))
		self.assertFalse(frappe.has_permission("CRM Organization", "read", self.organization.name))
		self.assertEqual(
			frappe.get_list("CRM Organization", filters={"name": self.organization.name}, pluck="name"), []
		)
		self.assert_private_title_absent(self.desk_load())

	def test_child_link_obeys_target_title_permission_without_hiding_the_row(self):
		for prop, value, fieldtype in (
			("title_field", "designation", "Data"),
			("show_title_field_in_link", 1, "Check"),
		):
			make_property_setter("Contact", None, prop, value, fieldtype, for_doctype=True)
		frappe.clear_cache(doctype="Contact")
		self.assert_title_metadata("Contact", "designation")
		link = frappe.get_meta("CRM Contacts", cached=False).get_field("contact")
		self.assertEqual((link.fieldtype, link.options), ("Link", "Contact"))
		secret = "Private contact title " + self.key
		contact = frappe.get_doc(
			{"doctype": "Contact", "first_name": "Desk contact", "designation": secret}
		).insert(set_name="contact-target-" + self.key)
		self.deal.append("contacts", {"contact": contact.name})
		self.deal.save()
		self.assertFalse(self.deal.reload().contact, "This case must reach the native child Link path")
		key = "Contact::" + contact.name
		self.assertEqual(self.desk_load()["_link_titles"][key], secret)
		frappe.set_user("Administrator")
		make_property_setter("Contact", "designation", "permlevel", 9, "Int")
		frappe.clear_cache(doctype="Contact")
		meta = self.assert_title_metadata("Contact", "designation")
		self.assertEqual(meta.get_field("designation").permlevel, 9)
		result = self.desk_load()
		self.assertTrue(frappe.has_permission("Contact", "read", contact.name))
		self.assertNotIn("designation", get_permitted_fields("Contact", permission_type="read"))
		self.assertNotIn(key, result.get("_link_titles", {}))
		self.assertNotIn(secret, frappe.as_json(result))
		document = next(doc for doc in result["docs"] if doc["doctype"] == "CRM Deal")
		self.assertEqual([row["contact"] for row in document["contacts"]], [contact.name])
		frappe.set_user("Administrator")
		self.assertEqual(frappe.get_doc("Contact", contact.name).designation, secret)

	def test_current_dynamic_link_uses_its_native_discriminator_and_target_permissions(self):
		# Existing CRM fields are VARCHAR-backed. Native Property Setters model a
		# supported customization without new columns, DDL or permission doubles.
		# A native Dynamic Link discriminator must be Select or Link to DocType.
		make_property_setter("CRM Deal", "organization_name", "fieldtype", "Select", "Select")
		make_property_setter("CRM Deal", "organization_name", "options", "CRM Organization", "Text")
		make_property_setter("CRM Deal", "website", "options", "organization_name", "Text")
		make_property_setter("CRM Deal", "website", "fieldtype", "Dynamic Link", "Select")
		frappe.clear_cache(doctype="CRM Deal")
		meta = frappe.get_meta("CRM Deal", cached=False)
		link = meta.get_field("website")
		self.assertEqual((link.fieldtype, link.options), ("Dynamic Link", "organization_name"))
		discriminator = meta.get_field("organization_name")
		self.assertEqual((discriminator.fieldtype, discriminator.options), ("Select", "CRM Organization"))
		self.deal = frappe.get_doc("CRM Deal", self.deal.name)
		self.deal.organization = None
		self.deal.organization_name = "CRM Organization"
		self.deal.website = self.organization.name
		self.deal.save()
		self.assertEqual(
			self.desk_load()["_link_titles"][self.title_key], self.organization.organization_name
		)
		self.protect_title("permlevel", 9)
		result = self.desk_load()
		self.assertNotIn(self.title_key, result.get("_link_titles", {}))
		self.assertNotIn(self.organization.organization_name, frappe.as_json(result))
		document = next(doc for doc in result["docs"] if doc["doctype"] == "CRM Deal")
		self.assertFalse(document.get("organization"))
		self.assertEqual(document["website"], self.organization.name)
		self.assertEqual(document["organization_name"], "CRM Organization")
		frappe.set_user("Administrator")
		self.assertEqual(frappe.get_doc("CRM Deal", self.deal.name).website, self.organization.name)

	def test_dispatcher_drops_unrelated_candidates_without_mutating_document_or_map(self):
		unrelated = self.make_organization("Unrelated title " + self.key)
		frappe.set_user(self.user)
		self.assertTrue(frappe.has_permission("CRM Organization", "read", unrelated.name))
		document = frappe.get_doc("CRM Deal", self.deal.name)
		document.apply_fieldlevel_read_permissions()
		before = copy.deepcopy(document.as_dict())
		candidates = {
			self.title_key: self.organization.organization_name,
			"CRM Organization::" + unrelated.name: unrelated.organization_name,
			"CRM Organization::missing-" + self.key: "Untrusted missing candidate",
			"unexpected key": "Untrusted extra candidate",
		}
		original = copy.deepcopy(candidates)
		result = load.project_link_titles(document, candidates, user=self.user)
		self.assertEqual(result, {self.title_key: self.organization.organization_name})
		self.assertEqual(candidates, original)
		self.assertEqual(document.as_dict(), before)

	def test_supported_base_rejects_missing_title_capability(self):
		self.assertEqual(load.LINK_TITLES_FILTER_VERSION, 1)
		self.assertIn(
			"crm.permissions.link_titles.project", frappe.get_hooks("filter_link_titles")["CRM Deal"]
		)
		activity_history.require_framework()
		with patch.object(load, "LINK_TITLES_FILTER_VERSION", 0):
			with self.assertRaises(frappe.PermissionError):
				activity_history.require_framework()
