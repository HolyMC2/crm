# Copyright (c) 2024, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.model.document import Document


class CRMInvitation(Document):
	# begin: auto-generated types
	# This code is auto-generated. Do not modify anything in this block.

	from typing import TYPE_CHECKING

	if TYPE_CHECKING:
		from frappe.types import DF

		accepted_at: DF.Datetime | None
		email: DF.Data
		email_sent_at: DF.Datetime | None
		invited_by: DF.Link | None
		key: DF.Data | None
		role: DF.Literal["", "Sales User", "Sales Manager", "System Manager"]
		status: DF.Literal["", "Pending", "Accepted", "Expired"]
	# end: auto-generated types

	def before_insert(self):
		frappe.utils.validate_email_address(self.email, True)

		self.key = frappe.generate_hash(length=12)
		self.invited_by = frappe.session.user
		self.status = "Pending"
		self.flags.ignore_permlevel_for_fields = ["key"]

	def validate(self):
		if self.role not in ("Sales User", "Sales Manager", "System Manager"):
			frappe.throw(_("Cannot invite for this role"), frappe.PermissionError)
		if self.flags.get("_crm_invitation_internal") or frappe.session.user == "Administrator":
			return
		roles = set(frappe.get_roles(frappe.session.user))
		if self.role == "System Manager" and "System Manager" not in roles:
			frappe.throw(_("You are not allowed to invite System Managers"), frappe.PermissionError)
		if self.role == "Sales Manager" and "System Manager" not in roles:
			frappe.throw(_("You are not allowed to invite Sales Managers"), frappe.PermissionError)
		if not (roles & {"Sales Manager", "System Manager"}):
			frappe.throw(_("Cannot invite for this role"), frappe.PermissionError)
		if self.is_new():
			if "System Manager" not in roles and frappe.db.exists(
				"Has Role", {"parenttype": "User", "parent": self.email, "role": "System Manager"}
			):
				frappe.throw(_("You are not allowed to invite System Managers"), frappe.PermissionError)
			return
		before = (
			self.get_doc_before_save()
			or frappe.db.get_value(
				"CRM Invitation",
				self.name,
				["email", "role", "key", "status", "invited_by"],
				as_dict=True,
			)
			or {}
		)
		if self.get("key") != before.get("key"):
			frappe.throw(_("Cannot invite for this role"), frappe.PermissionError)
		if "System Manager" not in roles and any(
			self.get(field) != before.get(field) for field in ("email", "role", "status", "invited_by")
		):
			frappe.throw(_("You are not allowed to invite System Managers"), frappe.PermissionError)

	def on_trash(self):
		if frappe.session.user == "Administrator":
			return
		if "System Manager" not in frappe.get_roles(frappe.session.user) and self.role in (
			"System Manager",
			"Sales Manager",
		):
			frappe.throw(_("You are not allowed to invite System Managers"), frappe.PermissionError)

	def after_insert(self):
		self.flags.pop("ignore_permlevel_for_fields", None)
		self.invite_via_email()

	def invite_via_email(self):
		invite_link = frappe.utils.get_url(f"/api/method/crm.api.accept_invitation?key={self.key}")
		if frappe.local.dev_server:
			print(f"Invite link for {self.email}: {invite_link}")  # nosemgrep

		title = "CRM"
		template = "crm_invitation"

		frappe.sendmail(
			recipients=self.email,
			subject=f"You have been invited to join {title}",
			template=template,
			args={"title": title, "invite_link": invite_link},
			now=True,
		)
		self.db_set("email_sent_at", frappe.utils.now())

	@frappe.whitelist(methods=["POST"])
	def accept_invitation(self):
		frappe.only_for("System Manager", True)
		self.reload()
		if self.accept():
			# the invitee was not around to set a password, mail them a link to do it
			frappe.get_doc("User", self.email).send_welcome_mail_to_user()

	def accept(self):
		if self.status != "Pending":
			frappe.throw(_("Invalid or expired key"))

		user, is_new_user = self.create_user_if_not_exists()
		user.append_roles(self.role)
		if self.role == "System Manager":
			user.append_roles("Sales Manager", "Sales User")
		elif self.role == "Sales Manager":
			user.append_roles("Sales User")
		user.save(ignore_permissions=True)

		self.status = "Accepted"
		self.accepted_at = frappe.utils.now()
		self.key = None
		self.flags._crm_invitation_internal = True
		self.save(ignore_permissions=True)

		return is_new_user

	def create_user_if_not_exists(self):
		if not frappe.db.exists("User", self.email):
			first_name = self.email.split("@")[0].title()
			user = frappe.get_doc(
				doctype="User",
				user_type="System User",
				email=self.email,
				send_welcome_email=0,
				first_name=first_name,
				default_app="crm",
			).insert(ignore_permissions=True)
			return user, True

		return frappe.get_doc("User", self.email), False


def expire_invitations():
	"""expire invitations after 3 days"""
	from frappe.utils import add_days, now

	days = 3
	invitations_to_expire = frappe.db.get_all(
		"CRM Invitation", filters={"status": "Pending", "creation": ["<", add_days(now(), -days)]}
	)
	for invitation in invitations_to_expire:
		invitation = frappe.get_doc("CRM Invitation", invitation.name)
		invitation.status = "Expired"
		invitation.flags._crm_invitation_internal = True
		invitation.save(ignore_permissions=True)
