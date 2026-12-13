# Copyright (c) 2024, Frappe Technologies Pvt. Ltd. and Contributors
# See license.txt

from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import add_days, now

IGNORE_TEST_RECORD_DEPENDENCIES = ["User"]


class TestCRMInvitation(IntegrationTestCase):
	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		super().tearDown()

	def make_invitation(self, email="invitee@example.com", role="Sales User"):
		"""Create a Pending invitation without actually sending an email."""
		with patch.object(frappe, "sendmail"):
			return frappe.get_doc(
				doctype="CRM Invitation",
				email=email,
				role=role,
			).insert(ignore_permissions=True)

	def test_new_invitation_is_pending_with_key(self):
		invitation = self.make_invitation()
		self.assertEqual(invitation.status, "Pending")
		self.assertTrue(invitation.key)
		self.assertEqual(invitation.invited_by, frappe.session.user)

	def test_accept_pending_invitation(self):
		invitation = self.make_invitation()

		invitation.accept()

		self.assertEqual(invitation.status, "Accepted")
		self.assertTrue(invitation.accepted_at)
		self.assertTrue(frappe.db.exists("User", invitation.email))

	def test_accept_clears_key(self):
		"""The key is wiped after acceptance so the invite link cannot be reused."""
		invitation = self.make_invitation()

		invitation.accept()

		self.assertIsNone(invitation.key)
		self.assertFalse(frappe.db.get_value("CRM Invitation", invitation.name, "key"))

	def test_accept_already_accepted_raises(self):
		"""An already-accepted invitation cannot be accepted again."""
		invitation = self.make_invitation()
		invitation.accept()

		invitation.reload()
		with self.assertRaises(frappe.ValidationError):
			invitation.accept()

	def test_accept_expired_invitation_raises(self):
		invitation = self.make_invitation()
		invitation.status = "Expired"
		invitation.save(ignore_permissions=True)

		with self.assertRaises(frappe.ValidationError):
			invitation.accept()

	def test_accept_reports_newly_created_user(self):
		invitation = self.make_invitation(email="brand-new@example.com")

		self.assertTrue(invitation.accept())
		self.assertEqual(frappe.db.get_value("User", invitation.email, "default_app"), "crm")

	def test_accept_reports_existing_user(self):
		frappe.get_doc(
			doctype="User",
			user_type="System User",
			email="already-there@example.com",
			send_welcome_email=0,
			first_name="Already There",
		).insert(ignore_permissions=True)
		invitation = self.make_invitation(email="already-there@example.com")

		self.assertFalse(invitation.accept())

	def test_accept_invitation_sends_new_user_to_set_password(self):
		"""A new user must set a password instead of being logged in directly."""
		from crm.api import accept_invitation

		invitation = self.make_invitation(email="new-invitee@example.com")

		accept_invitation(key=invitation.key)

		self.assertEqual(frappe.local.response["type"], "redirect")
		self.assertIn("/update-password?key=", frappe.local.response["location"])

	def test_accept_invitation_logs_in_existing_user(self):
		"""An existing user already has a password, so log them straight in."""
		from crm.api import accept_invitation

		frappe.get_doc(
			doctype="User",
			user_type="System User",
			email="existing-invitee@example.com",
			send_welcome_email=0,
			first_name="Existing Invitee",
		).insert(ignore_permissions=True)
		invitation = self.make_invitation(email="existing-invitee@example.com")

		with patch.object(frappe.local, "login_manager", create=True) as login_manager:
			accept_invitation(key=invitation.key)

		login_manager.login_as.assert_called_once_with("existing-invitee@example.com")
		self.assertEqual(frappe.local.response["location"], "/crm")

	def test_accept_invitation_sends_a_two_step_user_to_the_sign_in_page(self):
		"""login_as never asks for the second factor, so a person with a code signs in on /login."""
		from crm.api import accept_invitation

		frappe.get_doc(
			doctype="User",
			user_type="System User",
			email="two-step-invitee@example.com",
			send_welcome_email=0,
			first_name="Two Step Invitee",
		).insert(ignore_permissions=True)
		invitation = self.make_invitation(email="two-step-invitee@example.com")

		with (
			patch("crm.api.should_run_2fa", return_value=True),
			patch.object(frappe.local, "login_manager", create=True) as login_manager,
		):
			accept_invitation(key=invitation.key)

		login_manager.login_as.assert_not_called()
		self.assertEqual(frappe.local.response["location"], "/login?redirect-to=%2Fcrm")

	def test_desk_accept_mails_new_user_a_set_password_link(self):
		invitation = self.make_invitation(email="desk-invitee@example.com")

		with patch("frappe.core.doctype.user.user.User.send_welcome_mail_to_user") as welcome_mail:
			invitation.accept_invitation()

		welcome_mail.assert_called_once()

	def test_desk_accept_does_not_mail_existing_user(self):
		frappe.get_doc(
			doctype="User",
			user_type="System User",
			email="desk-existing@example.com",
			send_welcome_email=0,
			first_name="Desk Existing",
		).insert(ignore_permissions=True)
		invitation = self.make_invitation(email="desk-existing@example.com")

		with patch("frappe.core.doctype.user.user.User.send_welcome_mail_to_user") as welcome_mail:
			invitation.accept_invitation()

		welcome_mail.assert_not_called()

	def test_expire_invitations_expires_old_pending_invites(self):
		from crm.fcrm.doctype.crm_invitation.crm_invitation import expire_invitations

		invitation = self.make_invitation(email="stale@example.com")
		frappe.db.set_value(
			"CRM Invitation", invitation.name, "creation", add_days(now(), -4), update_modified=False
		)

		expire_invitations()

		self.assertEqual(frappe.db.get_value("CRM Invitation", invitation.name, "status"), "Expired")

	def test_accept_grants_role_to_user(self):
		invitation = self.make_invitation(email="manager@example.com", role="Sales Manager")

		invitation.accept()

		user = frappe.get_doc("User", invitation.email)
		user_roles = {r.role for r in user.roles}
		self.assertIn("Sales Manager", user_roles)
		self.assertIn("Sales User", user_roles)

	def _ensure_user(self, email, *roles):
		if frappe.db.exists("User", email):
			user = frappe.get_doc("User", email)
		else:
			user = frappe.get_doc(
				doctype="User",
				user_type="System User",
				email=email,
				first_name=email.split("@")[0].title(),
				send_welcome_email=0,
			).insert(ignore_permissions=True)
		user.roles = []
		user.append_roles(*roles)
		user.save(ignore_permissions=True)
		return email

	def test_sales_manager_cannot_escalate_or_read_keys(self):
		sm = self._ensure_user("sm-inviter@example.com", "Sales Manager", "Sales User")
		sysmgr = self._ensure_user(
			"sysmgr-target@example.com", "System Manager", "Sales Manager", "Sales User"
		)
		try:
			frappe.set_user(sm)
			for target_email, target_role in (
				(sm, "System Manager"),
				("other-admin@example.com", "System Manager"),
				("other-sm@example.com", "Sales Manager"),
				(sysmgr, "Sales User"),
			):
				with (
					patch.object(frappe, "sendmail"),
					self.assertRaises(frappe.PermissionError),
				):
					frappe.get_doc(
						doctype="CRM Invitation",
						email=target_email,
						role=target_role,
					).insert()

			with patch.object(frappe, "sendmail") as mock_mail:
				allowed = frappe.get_doc(
					doctype="CRM Invitation",
					email="legit-seller@example.com",
					role="Sales User",
				).insert()

			stored_key = frappe.db.get_value("CRM Invitation", allowed.name, "key")
			self.assertTrue(stored_key)
			self.assertIn(f"key={stored_key}", mock_mail.call_args.kwargs["args"]["invite_link"])
			self.assertNotIn("key", allowed.flags.get("ignore_permlevel_for_fields", []))

			rows = frappe.get_list(
				"CRM Invitation", filters={"name": allowed.name}, fields=["name", "email", "role", "key"]
			)
			self.assertEqual(len(rows), 1)
			self.assertNotIn("key", rows[0])

			loaded = frappe.get_doc("CRM Invitation", allowed.name)
			loaded.apply_fieldlevel_read_permissions()
			self.assertIsNone(loaded.get("key"))
			self.assertIsNone(loaded.as_dict().get("key"))

			fresh = frappe.get_doc("CRM Invitation", allowed.name)
			with self.assertRaises(frappe.PermissionError):
				fresh.role = "System Manager"
				fresh.save()

			fresh = frappe.get_doc("CRM Invitation", allowed.name)
			with self.assertRaises(frappe.PermissionError):
				fresh.accept_invitation()

			frappe.set_user(sysmgr)
			with patch.object(frappe, "sendmail"):
				sys_invite = frappe.get_doc(
					doctype="CRM Invitation",
					email="sys-new@example.com",
					role="System Manager",
				).insert()
			self.assertTrue(frappe.db.get_value("CRM Invitation", sys_invite.name, "key"))

			frappe.set_user(sm)
			with self.assertRaises(frappe.PermissionError):
				frappe.delete_doc("CRM Invitation", sys_invite.name)
			frappe.delete_doc("CRM Invitation", allowed.name)

			frappe.set_user(sysmgr)
			with patch("frappe.core.doctype.user.user.User.send_welcome_mail_to_user"):
				sys_invite.accept_invitation()
			sys_invite.reload()
			self.assertEqual(sys_invite.status, "Accepted")
		finally:
			frappe.set_user("Administrator")

	def test_sales_user_cannot_read_invitations_and_accept_is_post_only(self):
		su = self._ensure_user("su-nosy@example.com", "Sales User")
		try:
			frappe.set_user(su)
			self.assertFalse(frappe.has_permission("CRM Invitation", "read", user=su))
			with self.assertRaises(frappe.PermissionError):
				frappe.get_list("CRM Invitation", fields=["name", "key"])
		finally:
			frappe.set_user("Administrator")

		from crm.fcrm.doctype.crm_invitation.crm_invitation import CRMInvitation

		self.assertEqual(
			list(frappe.allowed_http_methods_for_whitelisted_func.get(CRMInvitation.accept_invitation, [])),
			["POST"],
		)
