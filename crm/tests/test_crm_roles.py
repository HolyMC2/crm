"""Who may change whose CRM role (crm/api/user.py), as the people who use the Users settings."""

from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from crm.api import user as user_api

OWNER = "roles-dueno@example.com"
MANAGER = "roles-gerente@example.com"
SELLER = "roles-vendedor@example.com"
OTHER_MANAGER = "roles-otro-gerente@example.com"


def make_user(email, *roles):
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
		make_user(OWNER, "System Manager", "Sales Manager", "Sales User")
		make_user(MANAGER, "Sales Manager", "Sales User")
		make_user(OTHER_MANAGER, "Sales Manager", "Sales User")
		make_user(SELLER, "Sales User")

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
		self.as_user(OWNER, user_api.update_user_role, SELLER, "System Manager")
		self.as_user(OWNER, user_api.remove_crm_roles_from_user, SELLER)
		self.assertEqual(hidden(OTHER_MANAGER), [])
		self.assertEqual(hidden(SELLER), ["Website"])

	def test_an_accepted_invitation_hides_no_modules(self):
		with patch("frappe.sendmail"):
			invitation = frappe.get_doc(
				{"doctype": "CRM Invitation", "email": "roles-invitado@example.com", "role": "Sales User"}
			).insert(ignore_permissions=True)
		invitation.accept()
		self.assertEqual(roles("roles-invitado@example.com"), {"Sales User"})
		self.assertEqual(hidden("roles-invitado@example.com"), [])
