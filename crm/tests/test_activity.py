"""Native timeline parity and constant attachment reads as history grows.

Real linked-row permissions and projection; no provider or permission doubles.

Native Version history must not bypass current masking through the RPC envelope.

Native Desk load/save and follow paths must apply the current recipient's policy.
"""

import copy
import json
from collections import Counter
from unittest.mock import patch
from uuid import uuid4

import frappe
from frappe.core.doctype.version import version as native_version
from frappe.custom.doctype.property_setter.property_setter import make_property_setter
from frappe.desk.form import document_follow, load, save
from frappe.desk.form.assign_to import remove as remove_assignment
from frappe.permissions import add_permission, update_permission_property
from frappe.tests import IntegrationTestCase
from frappe.utils import CallbackManager, now_datetime

from crm.api import activities
from crm.api.activities import get_activities
from crm.fcrm.doctype.crm_call_log import crm_call_log as calls
from crm.permissions import activity_history as history
from crm.tests.test_offers import OfferFixture


def remote_file(doctype, name):
	"""Native remote-file metadata needs neither disk content nor HTTP."""
	return frappe.get_doc(
		{
			"doctype": "File",
			"file_name": "Support.txt",
			"file_url": f"https://assets.example.invalid/{uuid4().hex}.txt",
			"attached_to_doctype": doctype,
			"attached_to_name": name,
		}
	).insert()


class TestActivityBatchQueries(OfferFixture, IntegrationTestCase):
	def setUp(self):
		super().setUp()
		self.enterContext(patch("frappe.enqueue"))
		self.enterContext(patch("frappe.sendmail"))
		self.enterContext(patch("frappe.publish_realtime"))
		self.enterContext(
			patch("requests.sessions.Session.request", side_effect=AssertionError("No transport"))
		)
		self.make_fixture()

	def tearDown(self):
		frappe.set_user("Administrator")
		super().tearDown()

	def comment_with_file(self, deal):
		comment = deal.add_comment("Comment", "Fictional support note")
		file = remote_file("Comment", comment.name)
		return comment, file

	def test_same_named_lead_and_deal_keep_direct_and_dynamic_activity_scopes(self):
		lead = frappe.get_doc(
			{
				"doctype": "CRM Lead",
				"first_name": "Same name",
				"status": "New",
				"lead_owner": self.user,
			}
		).insert(set_name=self.deal.name)
		expected = {}
		for doctype in ("CRM Lead", "CRM Deal"):
			common = {"reference_doctype": doctype, "reference_docname": self.deal.name}
			note = frappe.get_doc({"doctype": "FCRM Note", "title": doctype + " note", **common}).insert()
			task = frappe.get_doc({"doctype": "CRM Task", "title": doctype + " task", **common}).insert()
			call_values = {
				"doctype": "CRM Call Log",
				"telephony_medium": "Manual",
				"caller": self.user,
				"type": "Outgoing",
				"from": "+12025550100",
				"to": "+12025550123",
				"status": "Completed",
			}
			direct = frappe.get_doc({**call_values, **common}).insert()
			dynamic = frappe.get_doc(
				{
					**call_values,
					"links": [{"link_doctype": doctype, "link_name": self.deal.name}],
				}
			).insert()
			expected[doctype] = ({direct.name, dynamic.name}, {note.name}, {task.name})
		frappe.set_user(self.user)
		for doctype, names in expected.items():
			with self.subTest(doctype=doctype):
				result = activities.get_activities(self.deal.name, doctype=doctype)
				self.assertEqual(tuple({row["name"] for row in rows} for rows in result[1:4]), names)
				self.assertTrue(all(row["is_lead"] == (doctype == "CRM Lead") for row in result[0]))
		# The old name-only contract remains Deal-first; new clients identify the parent.
		self.assertEqual(
			activities.get_activities(self.deal.name), activities.get_activities(self.deal.name, "CRM Deal")
		)
		frappe.set_user("Administrator")
		# Native owner changes intentionally preserve other assignees. Revoke
		# this seller's assignment through the normal command before asserting
		# denial; changing ownership alone is not a valid private-record fixture.
		remove_assignment("CRM Lead", lead.name, self.user)
		lead.reload()
		lead.lead_owner = "Administrator"
		lead.save()
		self.assertFalse(
			frappe.db.exists(
				"ToDo",
				{
					"reference_type": "CRM Lead",
					"reference_name": lead.name,
					"allocated_to": self.user,
					"status": ["!=", "Cancelled"],
				},
			)
		)
		self.assertFalse(
			frappe.db.exists(
				"DocShare", {"share_doctype": "CRM Lead", "share_name": lead.name, "user": self.user}
			)
		)
		self.assertEqual(lead.reload().lead_owner, "Administrator")
		frappe.set_user(self.user)
		self.assertFalse(frappe.has_permission("CRM Lead", "read", lead.name))
		with self.assertRaises(frappe.PermissionError):
			activities.get_activities(lead.name, doctype="CRM Lead")
		self.assertEqual(
			{row["name"] for row in activities.get_activities(self.deal.name, "CRM Deal")[1]},
			expected["CRM Deal"][0],
		)
		with self.assertRaises(frappe.ValidationError):
			activities.get_activities(self.deal.name, doctype="Sales Order")

	def test_communication_and_automated_files_cannot_borrow_comment_names(self):
		comment, comment_file = self.comment_with_file(self.deal)
		communications = []
		for kind in ("Communication", "Automated Message"):
			communication = frappe.get_doc(
				{
					"doctype": "Communication",
					"communication_type": kind,
					"communication_medium": "Email",
					"sent_or_received": "Received",
					"subject": "Fictional " + kind,
					"content": "Support reply",
					"reference_doctype": "CRM Deal",
					"reference_name": self.deal.name,
				}
			).insert()
			communications.append((communication, remote_file("Communication", communication.name)))
		foreign = frappe.get_doc(
			{
				"doctype": "Communication",
				"communication_type": "Communication",
				"communication_medium": "Email",
				"sent_or_received": "Received",
				"subject": "Foreign reply",
				"reference_doctype": "CRM Deal",
				"reference_name": self.other.name,
			}
		).insert(set_name=comment.name)
		foreign_file = remote_file("Communication", foreign.name)
		frappe.set_user(self.user)
		result, _ = self.read_timeline()
		entry = next(row for row in result[0] if row.get("name") == comment.name)
		self.assertEqual([row["name"] for row in entry["attachments"]], [comment_file.name])
		for communication, file in communications:
			entry = next(
				row
				for row in result[0]
				if isinstance(row.get("data"), dict) and row["data"].get("subject") == communication.subject
			)
			self.assertEqual([row["name"] for row in entry["data"]["attachments"]], [file.name])
		self.assertNotIn(foreign_file.file_url, frappe.as_json(result))

	def read_timeline(self):
		queries = []
		native_sql = frappe.db.sql

		def observe(query, *args, **kwargs):
			if "tabFile" in str(query) and str(query).lstrip().lower().startswith("select"):
				queries.append(1)  # Counts only; no SQL/values in test artifacts.
			return native_sql(query, *args, **kwargs)

		with (
			patch.object(frappe.db, "sql", side_effect=observe),
			patch.object(activities, "get_linked_calls", wraps=activities.get_linked_calls) as calls,
		):
			result = activities.get_activities(self.deal.name)
			self.assertEqual(calls.call_count, 1)
		return result, len(queries)

	def test_more_comments_preserve_all_files_without_per_comment_queries(self):
		first = self.comment_with_file(self.deal)
		foreign = self.comment_with_file(self.other)
		frappe.set_user(self.user)
		before, small_reads = self.read_timeline()
		self.assertGreater(small_reads, 0, "The observer must see real attachment SQL")
		frappe.set_user("Administrator")
		pairs = [first, *(self.comment_with_file(self.deal) for _ in range(14))]
		frappe.set_user(self.user)
		after, larger_reads = self.read_timeline()
		self.assertEqual(larger_reads, small_reads)
		comments = {row["name"]: row for row in after[0] if row["activity_type"] == "comment"}
		for comment, file in pairs:
			files = comments[comment.name]["attachments"]
			self.assertEqual([row["name"] for row in files], [file.name])
			self.assertEqual(set(files[0]), set(activities.ATTACHMENT_FIELDS))
		self.assertNotIn(foreign[0].name, comments)
		self.assertNotIn(foreign[1].file_url, frappe.as_json(after))
		self.assertEqual(before[1:], after[1:])  # Calls/notes/tasks/parent files unchanged.

	def test_native_parent_denial_precedes_attachment_queries(self):
		self.comment_with_file(self.other)
		frappe.set_user(self.user)
		self.assertFalse(frappe.has_permission("CRM Deal", "read", self.other.name))
		with patch.object(
			activities, "_activity_attachments", wraps=activities._activity_attachments
		) as batch:
			with self.assertRaises(frappe.PermissionError):
				activities.get_activities(self.other.name)
			batch.assert_not_called()

	def test_empty_native_history_never_queries_an_unbounded_attachment_scope(self):
		with patch.object(frappe.db, "get_all", wraps=frappe.db.get_all) as reads:
			self.assertEqual(
				activities._activity_attachments(
					frappe._dict(comments=[], communications=[], automated_messages=[])
				),
				{},
			)
			reads.assert_not_called()


class TestActivityLinkedScope(OfferFixture, IntegrationTestCase):
	def setUp(self):
		super().setUp()
		self.previous_user = frappe.session.user
		frappe.set_user("Administrator")
		self.point = "linked_scope_" + frappe.generate_hash(length=8)
		frappe.db.savepoint(self.point)
		self.callbacks = {
			name: getattr(frappe.db, name)
			for name in ("before_commit", "after_commit", "before_rollback", "after_rollback")
		}
		self.had_realtime_log = hasattr(frappe.local, "_realtime_log")
		self.realtime_log = getattr(frappe.local, "_realtime_log", None)
		if self.had_realtime_log:
			del frappe.local._realtime_log
		for name in self.callbacks:
			setattr(frappe.db, name, CallbackManager())
		self.addCleanup(self.restore_fixture)
		self.enterContext(patch("frappe.enqueue"))
		self.enterContext(patch("frappe.sendmail"))
		self.enterContext(patch("frappe.publish_realtime"))
		self.enterContext(
			patch("requests.sessions.Session.request", side_effect=AssertionError("No transport"))
		)
		self.make_fixture()
		frappe.db.set_single_value("FCRM Settings", "enable_sales_hierarchy", 0)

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
				for doctype in (
					"CRM Call Log",
					"Dynamic Link",
					"FCRM Note",
					"CRM Task",
					"User",
					"Contact",
					"Contact Phone",
					"CRM Lead",
					"CRM Deal",
				):
					frappe.clear_cache(doctype=doctype)
				if getattr(self, "user", None):
					frappe.clear_cache(user=self.user)
				frappe.clear_document_cache("FCRM Settings", "FCRM Settings")
			finally:
				for name, callbacks in self.callbacks.items():
					setattr(frappe.db, name, callbacks)
				if hasattr(frappe.local, "_realtime_log"):
					del frappe.local._realtime_log
				if self.had_realtime_log:
					frappe.local._realtime_log = self.realtime_log
				frappe.set_user(self.previous_user)

	def call(self, *, direct=True, **values):
		return frappe.get_doc(
			{
				"doctype": "CRM Call Log",
				"type": "Outgoing",
				"caller": self.user,
				"from": "+12025550100",
				"to": "+12025550123",
				"status": "Completed",
				"duration": 123,
				**({"reference_doctype": "CRM Deal", "reference_docname": self.deal.name} if direct else {}),
				**values,
			}
		).insert()

	def note(self, **values):
		return frappe.get_doc(
			{
				"doctype": "FCRM Note",
				"title": "Readable note " + frappe.generate_hash(length=6),
				"reference_doctype": "CRM Deal",
				"reference_docname": self.deal.name,
				**values,
			}
		).insert()

	def task(self, **values):
		return (
			frappe.get_doc(
				{
					"doctype": "CRM Task",
					"title": "Readable task " + frappe.generate_hash(length=6),
					"reference_doctype": "CRM Deal",
					"reference_docname": self.deal.name,
					**values,
				}
			)
			.insert()
			.reload()
		)

	def link(self, call, *documents):
		call.reload()
		for document in documents:
			call.link_with_reference_doc(document.doctype, document.name)
		call.save()

	def protect(self, doctype, field, prop="mask", value=1):
		frappe.set_user("Administrator")
		make_property_setter(doctype, field, prop, value, "Check" if prop == "mask" else "Int")
		frappe.clear_cache(doctype=doctype)
		frappe.set_user(self.user)

	def restrict(self, doctype, name):
		frappe.set_user("Administrator")
		frappe.get_doc(
			{
				"doctype": "User Permission",
				"user": self.user,
				"allow": doctype,
				"for_value": str(name),
				"apply_to_all_doctypes": 0,
				"applicable_for": doctype,
			}
		).insert()
		frappe.clear_cache(user=self.user)
		frappe.set_user(self.user)

	def linked(self):
		return activities.get_linked_calls("CRM Deal", self.deal.name)

	def test_readable_parent_is_not_permission_to_its_calls_or_children(self):
		visible = self.call()
		private = self.call(
			caller="Administrator", to="+12025550999", recording_url="https://example.invalid/PRIVATE-CALL"
		)
		note = self.note(reference_doctype=None, reference_docname=None, content="PRIVATE-LINKED-NOTE")
		task = self.task(reference_doctype=None, reference_docname=None, description="PRIVATE-LINKED-TASK")
		self.link(private, self.deal, note, task)
		frappe.set_user(self.user)
		self.assertTrue(frappe.has_permission("CRM Deal", "read", self.deal.name))
		self.assertFalse(frappe.has_permission("CRM Call Log", "read", private.name))
		result = self.linked()
		self.assertEqual([row.name for row in result["calls"]], [visible.name])
		for secret in (
			private.name,
			private.to,
			private.recording_url,
			note.name,
			"PRIVATE-LINKED-NOTE",
			"PRIVATE-LINKED-TASK",
		):
			self.assertNotIn(secret, frappe.as_json(result))
		with self.assertRaises(frappe.PermissionError):
			calls.get_call_log(private.name)

	def test_recording_proxy_encodes_the_admitted_native_identifier(self):
		call = self.call(
			id="scope-" + self.key + "&other=1", recording_url="https://example.invalid/recording"
		)
		frappe.set_user(self.user)
		path = calls.get_call_log(call.name)["recording_url_path"]
		self.assertTrue(path.endswith("scope-" + self.key + "%26other%3D1"))
		self.assertNotIn("&other=1", path)

	def test_native_call_share_and_revocation_change_timeline_membership(self):
		shared = self.call(caller="Administrator")
		frappe.set_user(self.user)
		self.assertEqual(self.linked()["calls"], [])
		frappe.set_user("Administrator")
		frappe.share.add("CRM Call Log", shared.name, self.user, read=1)
		frappe.set_user(self.user)
		self.assertTrue(frappe.has_permission("CRM Call Log", "read", shared.name))
		self.assertEqual([row.name for row in self.linked()["calls"]], [shared.name])
		frappe.set_user("Administrator")
		frappe.share.remove("CRM Call Log", shared.name, self.user)
		frappe.set_user(self.user)
		self.assertEqual(self.linked()["calls"], [])

	def test_native_call_user_permission_intersects_hierarchy(self):
		allowed, denied = self.call(), self.call()
		self.restrict("CRM Call Log", allowed.name)
		self.assertTrue(frappe.has_permission("CRM Call Log", "read", allowed.name))
		self.assertFalse(frappe.has_permission("CRM Call Log", "read", denied.name))
		self.assertEqual([row.name for row in self.linked()["calls"]], [allowed.name])

	def test_child_rows_require_native_note_and_task_permissions(self):
		call = self.call()
		allowed_note, denied_note = self.note(), self.note(content="DENIED-NOTE-CONTENT")
		allowed_task, denied_task = self.task(), self.task(description="DENIED-TASK-CONTENT")
		self.link(call, self.deal, allowed_note, denied_note, allowed_task, denied_task)
		call.note = denied_note.name
		call.save()
		self.restrict("FCRM Note", allowed_note.name)
		self.restrict("CRM Task", allowed_task.name)
		self.assertFalse(frappe.has_permission("FCRM Note", "read", denied_note.name))
		self.assertFalse(frappe.has_permission("CRM Task", "read", denied_task.name))
		for result in (self.linked(), calls.get_call_log(call.name)):
			self.assertNotIn(denied_note.name, frappe.as_json(result))
			self.assertNotIn("DENIED-NOTE-CONTENT", frappe.as_json(result))
			self.assertNotIn("DENIED-TASK-CONTENT", frappe.as_json(result))
		self.assertEqual(
			[row.name for row in activities.get_linked_notes("CRM Deal", self.deal.name)], [allowed_note.name]
		)
		self.assertEqual(
			[row.name for row in activities.get_linked_tasks("CRM Deal", self.deal.name)], [allowed_task.name]
		)

	def test_detail_and_timeline_never_serialize_private_sibling_identity(self):
		private_lead = frappe.get_doc(
			{"doctype": "CRM Lead", "first_name": "Private parent", "lead_owner": "Administrator"}
		).insert()
		note = self.note(reference_docname=self.other.name)
		task = self.task(reference_doctype="CRM Lead", reference_docname=private_lead.name)
		call = self.call(reference_docname=self.other.name)
		self.link(call, private_lead, self.deal, note, task)
		frappe.set_user(self.user)
		self.assertFalse(frappe.has_permission("CRM Deal", "read", self.other.name))
		self.assertFalse(frappe.has_permission("CRM Lead", "read", private_lead.name))
		detail = calls.get_call_log(call.name)
		self.assertEqual(detail["_deal"], self.deal.name)
		self.assertEqual(detail["id"], call.id)  # Native add-note/task continuation.
		self.assertNotIn("links", detail)
		for result in (detail, self.linked()):
			self.assertNotIn(self.other.name, frappe.as_json(result))
			self.assertNotIn(private_lead.name, frappe.as_json(result))
		self.assertEqual(detail["_notes"][0].name, note.name)
		self.assertEqual(detail["_tasks"][0].name, task.name)

	def test_same_call_and_children_are_not_duplicated_across_reference_paths(self):
		lead = frappe.get_doc(
			{"doctype": "CRM Lead", "first_name": "Converted scope", "lead_owner": self.user}
		).insert()
		self.deal.reload()
		self.deal.lead = lead.name
		self.deal.save()
		call, note, task = self.call(), self.note(), self.task()
		self.link(call, self.deal, self.other, lead, note, task)
		call.note = note.name
		call.save()
		frappe.set_user(self.user)
		result = activities.get_activities(self.deal.name, "CRM Deal")
		self.assertEqual([row.name for row in result[1]], [call.name])
		self.assertEqual([row.name for row in result[2]], [note.name])
		self.assertEqual([row.name for row in result[3]], [task.name])

	def test_masked_and_restricted_scalars_do_not_leak_through_derived_values(self):
		call = self.call(recording_url="https://example.invalid/MASKED-RECORDING")
		note = self.note(content="MASKED-NOTE-CONTENT")
		task = self.task(description="RESTRICTED-TASK-CONTENT")
		self.link(call, self.deal, note, task)
		frappe.set_user(self.user)
		before = calls.get_call_log(call.name)
		self.assertIn("recording_url_path", before)
		self.assertIn("MASKED-NOTE-CONTENT", frappe.as_json(before))
		self.assertIn("RESTRICTED-TASK-CONTENT", frappe.as_json(before))
		self.protect("CRM Call Log", "recording_url")
		self.protect("CRM Call Log", "to")
		self.protect("FCRM Note", "content")
		self.protect("CRM Task", "description", "permlevel", 1)
		for result in (self.linked(), calls.get_call_log(call.name)):
			wire = frappe.as_json(result)
			for secret in (call.to, call.recording_url, "MASKED-NOTE-CONTENT", "RESTRICTED-TASK-CONTENT"):
				self.assertNotIn(secret, wire)
		self.assertNotIn("recording_url_path", calls.get_call_log(call.name))
		self.assertEqual(self.linked()["calls"][0]["status"], "Completed")

	def test_protected_table_and_child_relation_cannot_reveal_membership(self):
		call = self.call(direct=False)
		self.link(call, self.deal)
		frappe.set_user(self.user)
		self.assertEqual([row.name for row in self.linked()["calls"]], [call.name])
		self.protect("CRM Call Log", "links")
		self.assertEqual(self.linked()["calls"], [])
		self.assertNotIn(self.deal.name, frappe.as_json(calls.get_call_log(call.name)))
		self.protect("CRM Call Log", "links", value=0)
		self.assertEqual([row.name for row in self.linked()["calls"]], [call.name])
		self.protect("Dynamic Link", "link_name")
		self.assertEqual(self.linked()["calls"], [])
		self.assertNotIn(self.deal.name, frappe.as_json(calls.get_call_log(call.name)))
		self.protect("Dynamic Link", "link_name", value=0)
		self.assertEqual([row.name for row in self.linked()["calls"]], [call.name])
		self.protect("Dynamic Link", "link_name", "permlevel", 1)
		self.assertEqual(self.linked()["calls"], [])
		self.assertNotIn(self.deal.name, frappe.as_json(calls.get_call_log(call.name)))

	def test_administrator_keeps_native_access_to_higher_level_table(self):
		call = self.call(direct=False)
		self.link(call, self.deal)
		self.protect("CRM Call Log", "links", "permlevel", 1)
		self.assertNotIn("_deal", calls.get_call_log(call.name))
		frappe.set_user("Administrator")
		self.assertEqual(calls.get_call_log(call.name)["_deal"], self.deal.name)

	def test_protected_direct_reference_does_not_reveal_membership(self):
		call = self.call()
		frappe.set_user(self.user)
		self.assertEqual([row.name for row in self.linked()["calls"]], [call.name])
		self.protect("CRM Call Log", "reference_docname")
		self.assertEqual(self.linked()["calls"], [])
		self.assertNotIn(self.deal.name, frappe.as_json(calls.get_call_log(call.name)))

	def test_readable_call_children_are_complete_beyond_default_page(self):
		call = self.call()
		notes, tasks = [self.note() for _ in range(25)], [self.task() for _ in range(25)]
		self.link(call, self.deal, *notes, *tasks)
		frappe.set_user(self.user)
		result = calls.get_call_log(call.name)
		self.assertEqual([row.name for row in result["_notes"]], [row.name for row in notes])
		self.assertEqual([row.name for row in result["_tasks"]], [row.name for row in tasks])
		for row in result["_notes"] + result["_tasks"]:
			self.assertNotIn("reference_docname", row)
			self.assertNotIn("automation_source_name", row)

	def test_actor_contact_enrichment_is_detail_only_and_cannot_cross_user_permission(self):
		call = self.call()
		contact = frappe.get_doc(
			{
				"doctype": "Contact",
				"first_name": "Private phone identity",
				"phone_nos": [{"phone": call.to, "is_primary_mobile_no": 1}],
			}
		).insert()
		allowed = frappe.get_doc(
			{
				"doctype": "Contact",
				"first_name": "Other allowed identity",
				"phone_nos": [{"phone": "+12025550124", "is_primary_mobile_no": 1}],
			}
		).insert()
		frappe.set_user(self.user)
		self.assertEqual(calls.get_call_log(call.name)["_receiver"]["label"], contact.full_name)
		with patch.object(
			calls,
			"get_contact_by_phone_number",
			side_effect=AssertionError("Timeline must not enrich each phone"),
		):
			self.assertEqual(self.linked()["calls"][0]["_receiver"]["label"], call.to)
		self.restrict("Contact", allowed.name)
		self.assertFalse(frappe.has_permission("Contact", "read", contact.name))
		self.assertNotIn(contact.full_name, frappe.as_json(calls.get_call_log(call.name)))

	def test_native_user_profile_mask_suppresses_name_and_image(self):
		frappe.get_doc("User", self.user).add_roles("System Manager")
		user = frappe.get_doc("User", self.user)
		user.first_name = "PRIVATE-AGENT-LABEL"
		user.user_image = "https://example.invalid/PRIVATE-AGENT-IMAGE.png"
		user.save()
		call = self.call()
		frappe.set_user(self.user)
		self.assertEqual(calls.get_call_log(call.name)["_caller"]["label"], user.full_name)
		self.protect("User", "full_name")
		self.protect("User", "user_image")
		for result in (self.linked(), calls.get_call_log(call.name)):
			self.assertNotIn(user.full_name, frappe.as_json(result))
			self.assertNotIn(user.user_image, frappe.as_json(result))
		self.assertEqual(self.linked()["calls"][0]["_caller"]["label"], self.user)

	def test_parent_denial_precedes_any_call_selection(self):
		frappe.set_user(self.user)
		with patch.object(
			activities, "readable_activity_fields", side_effect=AssertionError("No linked query")
		):
			for helper in (
				activities.get_linked_calls,
				activities.get_linked_notes,
				activities.get_linked_tasks,
			):
				with self.assertRaises(frappe.PermissionError):
					helper("CRM Deal", self.other.name)

	def test_timeline_activity_sql_does_not_grow_per_call_or_phone(self):
		first = self.call()
		self.link(first, self.deal)
		frappe.set_user(self.user)
		self.linked()  # Warm metadata/permission caches; not counted as evidence.

		def read():
			queries = Counter()
			native_sql = frappe.db.sql

			def observe(query, *args, **kwargs):
				text = str(query)
				if text.lstrip().lower().startswith("select"):
					for table in ("CRM Call Log", "Dynamic Link", "User", "Contact Phone"):
						if f"`tab{table}`" in text:
							queries[table] += 1  # Counts only; no SQL/values in artifacts.
				return native_sql(query, *args, **kwargs)

			with patch.object(frappe.db, "sql", side_effect=observe):
				result = self.linked()
			return result, queries

		before, small = read()
		self.assertGreater(small["CRM Call Log"], 0)
		frappe.set_user("Administrator")
		for index in range(14):
			call = self.call(to=f"+1202555{1200 + index}")
			self.link(call, self.deal)
		frappe.set_user(self.user)
		self.linked()
		after, large = read()
		self.assertEqual(len(before["calls"]), 1)
		self.assertEqual(len(after["calls"]), 15)
		self.assertEqual(large, small)
		self.assertEqual(large["Contact Phone"], 0)


RESTRICTED_FIELD = "permlevel_secret"

RESTRICTED_VALUE = "salary is 100000"


class TestActivityPermlevel(IntegrationTestCase):
	"""A permlevel-restricted field is hidden on the form layout, so its values
	must not leak through the activity timeline either (frappe/crm#805).

	  rep@permlevel.test  -- Sales User, owns the lead, no permlevel 1 access
	  mgr@permlevel.test  -- Sales Manager, reads permlevel 1
	"""

	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		make_user("rep@permlevel.test", roles=["Sales User"])
		make_user("mgr@permlevel.test", roles=["Sales Manager"])

		if not frappe.db.exists("Custom Field", {"dt": "CRM Lead", "fieldname": RESTRICTED_FIELD}):
			frappe.get_doc(
				{
					"doctype": "Custom Field",
					"dt": "CRM Lead",
					"fieldname": RESTRICTED_FIELD,
					"label": "Permlevel Secret",
					"fieldtype": "Data",
					"permlevel": 1,
				}
			).insert(ignore_permissions=True)

		# only Sales Manager gets permlevel 1 on CRM Lead
		add_permission("CRM Lead", "Sales Manager", 1)
		update_permission_property("CRM Lead", "Sales Manager", 1, "write", 1)
		frappe.clear_cache(doctype="CRM Lead")

	def setUp(self):
		frappe.db.savepoint("test_activity_permlevel")

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback(save_point="test_activity_permlevel")

	def make_lead_with_restricted_change(self):
		lead = frappe.get_doc(
			{
				"doctype": "CRM Lead",
				"lead_owner": "rep@permlevel.test",
				"first_name": "Permlevel",
				"status": "New",
			}
		)
		lead.flags.ignore_mandatory = True
		lead.insert(ignore_permissions=True)

		lead.set(RESTRICTED_FIELD, RESTRICTED_VALUE)
		# the timeline is built from versions, which tests skip unless asked for
		lead.save(ignore_permissions=True, ignore_version=False)
		return lead

	def activities_as(self, user, name):
		frappe.set_user(user)
		try:
			with patch.dict(frappe.response, {}, clear=True):
				activities, *_ = get_activities(name)
				# Frappe serializes extra response keys alongside the returned message.
				self.assertNotIn("docinfo", frappe.response)
				if user == "rep@permlevel.test":
					self.assertNotIn(RESTRICTED_VALUE, frappe.as_json(frappe.response))
		finally:
			frappe.set_user("Administrator")
		return activities

	def test_restricted_field_change_is_hidden_from_activity(self):
		lead = self.make_lead_with_restricted_change()
		activities = self.activities_as("rep@permlevel.test", lead.name)

		self.assertNotIn(RESTRICTED_FIELD, changed_fields(activities))
		self.assertNotIn(RESTRICTED_VALUE, frappe.as_json(activities))

	def test_permitted_user_still_sees_the_change(self):
		lead = self.make_lead_with_restricted_change()
		activities = self.activities_as("mgr@permlevel.test", lead.name)

		self.assertIn(RESTRICTED_FIELD, changed_fields(activities))

	def test_unrestricted_fields_are_untouched(self):
		lead = self.make_lead_with_restricted_change()
		# A subsequent form save starts from the persisted version.
		lead.reload()
		lead.status = "Qualified"
		lead.save(ignore_permissions=True, ignore_version=False)

		activities = self.activities_as("rep@permlevel.test", lead.name)
		self.assertIn("status", changed_fields(activities))
		self.assertNotIn(RESTRICTED_FIELD, changed_fields(activities))
		status = next(
			entry
			for activity in activities
			for entry in [activity, *(activity.get("other_versions") or [])]
			if isinstance(entry.get("data"), dict) and entry["data"].get("field") == "status"
		)
		self.assertEqual(status["activity_type"], "changed")
		self.assertEqual(status["data"]["old_value"], "")
		self.assertEqual(status["data"]["value"], "")
		self.assertTrue(status["data"]["values_withheld"])


def changed_fields(activities):
	"""Fieldnames reported by the timeline, including grouped versions."""
	fields = set()
	for activity in activities:
		for entry in [activity, *(activity.get("other_versions") or [])]:
			data = entry.get("data")
			if isinstance(data, dict) and data.get("field"):
				fields.add(data["field"])
	return fields


def make_user(email, roles=None):
	if frappe.db.exists("User", email):
		return frappe.get_doc("User", email)
	user = frappe.get_doc(
		{
			"doctype": "User",
			"email": email,
			"first_name": email.split("@")[0],
			"send_welcome_email": 0,
		}
	).insert(ignore_permissions=True)
	for role in roles or []:
		user.add_roles(role)
	return user


class TestActivityPrivacy(OfferFixture, IntegrationTestCase):
	def setUp(self):
		super().setUp()
		# Frappe rolls back at class cleanup, not between methods. In particular,
		# a mask Property Setter must not affect the next method's positive control.
		frappe.db.savepoint("activity_privacy_fixture")
		self.addCleanup(self.restore_fixture)
		self.enterContext(patch("frappe.enqueue"))
		self.enterContext(patch("frappe.sendmail"))
		self.enterContext(patch("frappe.publish_realtime"))
		self.enterContext(
			patch("requests.sessions.Session.request", side_effect=AssertionError("No transport"))
		)
		self.make_fixture()
		self.enterContext(patch.dict(frappe.response, {}, clear=True))

	def restore_fixture(self):
		frappe.set_user("Administrator")
		try:
			frappe.db.rollback(save_point="activity_privacy_fixture")
		finally:
			frappe.clear_cache(doctype="CRM Deal")
			frappe.clear_cache(doctype="CRM Lead")

	def versioned_deal(self):
		self.deal.expected_deal_value = 812345.67
		self.deal.save(ignore_version=False)
		self.deal.reload()
		self.deal.probability = 61
		self.deal.save(ignore_version=False)

	def test_current_mask_hides_preexisting_version_values_and_raw_envelope(self):
		self.versioned_deal()
		# Prove native history actually contains the value before masking it.
		activities.get_docinfo("", "CRM Deal", self.deal.name)
		raw = frappe.response.pop("docinfo")
		stored_values = [
			change[2]
			for version in raw.versions
			for change in json.loads(version.data).get("changed", [])
			if change[0] == "expected_deal_value"
		]
		self.assertEqual(stored_values, [self.deal.get_formatted("expected_deal_value")])
		self.assertIn("expected_deal_value", changed_fields(activities.get_activities(self.deal.name)[0]))
		make_property_setter("CRM Deal", "expected_deal_value", "mask", 1, "Check")
		frappe.clear_cache(doctype="CRM Deal")
		frappe.set_user(self.user)
		self.assertTrue(frappe.has_permission("CRM Deal", "read", self.deal.name))
		result = activities.get_activities(self.deal.name)
		self.assertNotIn("expected_deal_value", changed_fields(result[0]))
		self.assertIn("probability", changed_fields(result[0]))
		self.assertNotIn("docinfo", frappe.response)
		# Includes the extra keys Frappe serializes beside the endpoint's result.
		self.assertNotIn(str(stored_values[0]), frappe.as_json({**frappe.response, "message": result}))

	def test_converted_lead_history_keeps_its_own_mask_and_attachment_scope(self):
		lead = frappe.get_doc(
			{
				"doctype": "CRM Lead",
				"first_name": "History",
				"status": "New",
				"lead_owner": self.user,
			}
		).insert()
		secret = "NESTED-PRIVATE-" + self.key
		lead.job_title = secret
		lead.save(ignore_version=False)
		lead.reload()
		lead.job_title = "Visible ordinary change"
		lead.save(ignore_version=False)
		lead.reload()
		lead.status = "Qualified"
		lead.save(ignore_version=False)
		comment = lead.add_comment("Comment", "Fictional lead history")
		file = remote_file("Comment", comment.name)
		self.deal.reload()
		self.deal.lead = lead.name
		self.deal.save()
		make_property_setter("CRM Lead", "job_title", "mask", 1, "Check")
		frappe.clear_cache(doctype="CRM Lead")
		frappe.set_user(self.user)
		self.assertTrue(frappe.has_permission("CRM Lead", "read", lead.name))
		self.assertTrue(frappe.has_permission("CRM Deal", "read", self.deal.name))
		with patch.object(activities, "get_linked_calls", wraps=activities.get_linked_calls) as calls:
			result = activities.get_activities(self.deal.name)
			self.assertEqual(calls.call_count, 2)
		self.assertNotIn("docinfo", frappe.response)
		self.assertNotIn(secret, frappe.as_json({**frappe.response, "message": result}))
		lead_history = [row for row in result[0] if row.get("is_lead")]
		self.assertIn("status", changed_fields(lead_history))
		self.assert_withheld_event(lead_history, "status")
		self.assertNotIn("job_title", changed_fields(lead_history))
		entry = next(row for row in lead_history if row.get("name") == comment.name)
		self.assertEqual([row["name"] for row in entry["attachments"]], [file.name])

	def assert_withheld_event(self, history, field):
		entry = next(
			entry
			for activity in history
			for entry in [activity, *(activity.get("other_versions") or [])]
			if isinstance(entry.get("data"), dict) and entry["data"].get("field") == field
		)
		self.assertEqual(entry["activity_type"], "changed")
		self.assertTrue(entry["data"]["field_label"])
		self.assertTrue(entry["creation"])
		self.assertTrue(entry["owner"])
		self.assertEqual(entry["data"]["old_value"], "")
		self.assertEqual(entry["data"]["value"], "")
		self.assertTrue(entry["data"]["values_withheld"])

	def test_deal_link_event_survives_projection_without_hiding_scalar_history(self):
		organization = frappe.get_doc(
			{
				"doctype": "CRM Organization",
				"organization_name": "History organization " + self.key,
				"currency": "USD",
			}
		).insert()
		self.deal.organization = organization.name
		self.deal.website = "https://example.invalid/history-" + self.key
		self.deal.save(ignore_version=False)
		stored = frappe.get_all(
			"Version",
			filters={"ref_doctype": "CRM Deal", "docname": self.deal.name},
			fields=["name", "data"],
			order_by="name",
		)
		self.assertTrue(
			any(
				change[0] == "organization" and change[2]
				for row in stored
				for change in json.loads(row.data).get("changed", [])
			)
		)
		frappe.set_user(self.user)
		history = activities.get_activities(self.deal.name, "CRM Deal")[0]
		self.assert_withheld_event(history, "organization")
		website = next(
			entry["data"]
			for activity in history
			for entry in [activity, *(activity.get("other_versions") or [])]
			if isinstance(entry.get("data"), dict) and entry["data"].get("field") == "website"
		)
		self.assertEqual(website["value"], self.deal.website)
		self.assertFalse(website.get("values_withheld"))
		frappe.set_user("Administrator")
		self.assertEqual(
			stored,
			frappe.get_all(
				"Version",
				filters={"ref_doctype": "CRM Deal", "docname": self.deal.name},
				fields=["name", "data"],
				order_by="name",
			),
		)

	def test_native_docinfo_is_internal_and_preserves_existing_response_state(self):
		self.versioned_deal()
		frappe.set_user(self.user)
		for previous in (None, {"unrelated": "existing response"}):
			with self.subTest(previous=previous):
				frappe.response["docinfo"] = previous
				frappe.response["unrelated"] = "keep"
				result = activities.get_activities(self.deal.name)
				self.assertIn("expected_deal_value", changed_fields(result[0]))
				self.assertIs(frappe.response["docinfo"], previous)
				self.assertEqual(frappe.response["unrelated"], "keep")

	def test_empty_first_version_change_cannot_echo_unfiltered_data(self):
		lead = frappe.get_doc(
			{
				"doctype": "CRM Lead",
				"first_name": "Malformed history",
				"status": "New",
				"lead_owner": self.user,
			}
		).insert()
		secret = "MALFORMED-HISTORY-" + self.key
		for document in (lead, self.deal):
			for empty in (None, []):
				frappe.get_doc(
					{
						"doctype": "Version",
						"ref_doctype": document.doctype,
						"docname": document.name,
						"data": json.dumps({"changed": [empty], "unfiltered": secret}),
					}
				).insert()
		frappe.set_user(self.user)
		for document in (lead, self.deal):
			with self.subTest(doctype=document.doctype):
				result = activities.get_activities(document.name, document.doctype)
				self.assertNotIn(secret, frappe.as_json({**frappe.response, "message": result}))
				self.assertNotIn("docinfo", frappe.response)

	def test_native_failure_does_not_leave_partial_docinfo_in_response(self):
		self.versioned_deal()
		frappe.set_user(self.user)
		native_docinfo = activities.get_docinfo

		def fail_after_native_load(*args):
			native_docinfo(*args)
			raise RuntimeError("Timeline interrupted after loading history")

		for has_previous in (False, True):
			with self.subTest(has_previous=has_previous), patch.dict(frappe.response, {}, clear=True):
				previous = {"unrelated": "preserved"}
				if has_previous:
					frappe.response["docinfo"] = previous
				with (
					patch.object(activities, "get_docinfo", side_effect=fail_after_native_load),
					self.assertRaisesRegex(RuntimeError, "Timeline interrupted"),
				):
					activities.get_activities(self.deal.name)
				if has_previous:
					self.assertIs(frappe.response["docinfo"], previous)
				else:
					self.assertNotIn("docinfo", frappe.response)


class TestHistoryProjection(OfferFixture, IntegrationTestCase):
	def setUp(self):
		super().setUp()
		self.actor = frappe.session.user
		self.point = "history_" + frappe.generate_hash(length=8)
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
		self.enterContext(patch.dict(frappe.response, {"docs": []}, clear=True))
		self.make_fixture()
		self.lead = frappe.get_doc(
			{
				"doctype": "CRM Lead",
				"first_name": "History fixture",
				"lead_owner": self.user,
				"status": "New",
			}
		).insert()
		history.require_framework()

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
				for doctype in ("CRM Lead", "CRM Deal", "CRM Contacts", "CRM Organization", "User"):
					frappe.clear_cache(doctype=doctype)
			finally:
				for name, callbacks in self.callbacks.items():
					setattr(frappe.db, name, callbacks)
				if hasattr(frappe.local, "_realtime_log"):
					del frappe.local._realtime_log
				if self.had_realtime:
					frappe.local._realtime_log = self.realtime
				frappe.set_user(self.actor)

	def protect(self, doctype, field, prop="mask", value=1):
		frappe.set_user("Administrator")
		make_property_setter(doctype, field, prop, value, "Check" if prop == "mask" else "Int")
		frappe.clear_cache(doctype=doctype)

	def stored(self, doc):
		return frappe.get_all(
			"Version",
			filters={"ref_doctype": doc.doctype, "docname": doc.name},
			fields=["name", "data"],
			order_by="name",
		)

	def version(self, doc, data):
		return frappe.get_doc(
			{"doctype": "Version", "ref_doctype": doc.doctype, "docname": doc.name, "data": json.dumps(data)}
		).insert()

	def project(self, data, doc=None, user=None):
		doc = doc or self.deal
		return history.project(doc.doctype, doc.name, data, user or self.user)

	def test_supported_framework_and_registered_parent_hooks(self):
		self.assertEqual(native_version.VERSION_HISTORY_FILTER_VERSION, 1)
		for doctype in ("CRM Lead", "CRM Deal"):
			self.assertIn(
				"crm.permissions.activity_history.project",
				frappe.get_hooks("filter_version_history")[doctype],
			)
		with patch.object(native_version, "VERSION_HISTORY_FILTER_VERSION", 0):
			with self.assertRaises(frappe.PermissionError):
				history.require_framework()

	def test_native_desk_load_and_docinfo_filter_historical_values_without_rewriting(self):
		for doc, field, secret, current in (
			(self.lead, "job_title", "OLD-PRIVATE-" + self.key, "Current job"),
			(self.deal, "expected_deal_value", 731928.45, 150),
		):
			with self.subTest(doctype=doc.doctype):
				frappe.set_user("Administrator")
				doc.set(field, secret)
				doc.save(ignore_version=False)
				doc.reload().set(field, current)
				doc.save(ignore_version=False)
				stored = self.stored(doc)
				old_values = [
					entry[2]
					for row in stored
					for entry in json.loads(row.data).get("changed", [])
					if entry[0] == field
				]
				self.assertTrue(old_values)
				self.protect(doc.doctype, field)
				frappe.set_user(self.user)
				for reader in (
					lambda: load.getdoc(doc.doctype, doc.name),
					lambda: load.get_docinfo(doctype=doc.doctype, name=doc.name),
				):
					with patch.dict(frappe.response, {"docs": []}, clear=True):
						reader()
						versions = frappe.response.docinfo.versions
						self.assertNotIn(
							field,
							[
								entry[0]
								for row in versions
								for entry in json.loads(row.data).get("changed", [])
							],
						)
						self.assertNotIn(str(old_values[0]), frappe.as_json(dict(frappe.response)))
				frappe.set_user("Administrator")
				self.assertEqual(self.stored(doc), stored)

	def test_native_save_response_cannot_reintroduce_masked_old_values(self):
		secret = "SAVED-HISTORY-" + self.key
		self.lead.job_title = secret
		self.lead.save(ignore_version=False)
		self.lead.reload().job_title = "Current role"
		self.lead.save(ignore_version=False)
		self.protect("CRM Lead", "job_title")
		stored = {row.name: row.data for row in self.stored(self.lead)}
		frappe.set_user(self.user)
		load.getdoc("CRM Lead", self.lead.name)
		payload = json.loads(frappe.as_json(frappe.response.docs[0]))
		payload["status"] = "Qualified"
		frappe.response.clear()
		frappe.response.docs = []
		save.savedocs(frappe.as_json(payload), "Save")
		self.assertEqual(frappe.db.get_value("CRM Lead", self.lead.name, "status"), "Qualified")
		self.assertTrue(frappe.response.docinfo.versions)
		self.assertNotIn(secret, frappe.as_json(dict(frappe.response)))
		frappe.set_user("Administrator")
		self.assertEqual(self.lead.reload().job_title, "Current role")
		self.assertEqual({row.name: row.data for row in self.stored(self.lead) if row.name in stored}, stored)

	def test_digest_uses_recipient_mask_while_session_is_administrator(self):
		self.deal.expected_deal_value = 827364.12
		self.deal.save(ignore_version=False)
		self.deal.reload().probability = 63
		self.deal.save(ignore_version=False)
		self.protect("CRM Deal", "expected_deal_value")
		self.assertEqual(frappe.session.user, "Administrator")
		result = document_follow.get_version("CRM Deal", self.deal.name, "Hourly", self.user)
		self.assertTrue(result)
		frappe.get_doc(
			{
				"doctype": "Document Follow",
				"ref_doctype": "CRM Deal",
				"ref_docname": self.deal.name,
				"user": self.user,
			}
		).insert()
		message, documents = document_follow.get_message_for_user("Hourly", self.user)
		self.assertTrue(message)
		self.assertEqual([row["reference_docname"] for row in documents], [self.deal.name])
		self.assertNotIn("827364", frappe.as_json(message))
		self.assertNotIn("827,364", frappe.as_json(message))
		wire = frappe.as_json(result)
		self.assertNotIn("827,364", wire)
		self.assertNotIn("827364", wire)
		self.assertIn("63", wire)
		self.assertEqual(frappe.session.user, "Administrator")
		data = {"changed": [["expected_deal_value", 1, 827364.12]]}
		self.assertIsNone(self.project(data))
		frappe.set_user(self.user)
		self.assertEqual(self.project(data, user="Administrator")["changed"], data["changed"])

	def test_parent_read_is_required_for_the_explicit_recipient(self):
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
		self.assertFalse(frappe.has_permission("CRM Deal", "read", self.other.name, user=self.user))
		with self.assertRaises(frappe.PermissionError):
			self.project({"changed": [["probability", 10, 20]]}, doc=self.other)

	def child_history(self):
		return {
			"added": [
				[
					"contacts",
					{
						"doctype": "CRM Contacts",
						"name": "historical-child",
						"idx": 1,
						"full_name": "Visible person",
						"phone": "PRIVATE-CHILD-PHONE",
						"parent": "PRIVATE-PARENT",
						"unknown_secret": "PRIVATE-EXTRA",
					},
				]
			],
			"removed": [
				[
					"contacts",
					{
						"doctype": "CRM Contacts",
						"name": "removed-child",
						"full_name": "Removed person",
						"phone": "PRIVATE-REMOVED-PHONE",
					},
				]
			],
			"row_changed": [
				[
					"contacts",
					1,
					"historical-child",
					[["phone", "PRIVATE-OLD", "PRIVATE-NEW"], ["full_name", "Before", "After"]],
				]
			],
		}

	def test_child_add_remove_and_every_diff_are_projected_without_mutation(self):
		data = self.child_history()
		original = copy.deepcopy(data)
		version = self.version(self.deal, data)
		self.protect("CRM Contacts", "phone")
		result = self.project(data)
		self.assertNotIn("PRIVATE-", frappe.as_json(result))
		self.assertEqual(result["added"][0][1]["full_name"], "Visible person")
		self.assertEqual(result["removed"][0][1]["full_name"], "Removed person")
		self.assertEqual(result["row_changed"][0][3], [["full_name", "Before", "After"]])
		self.assertEqual(data, original)
		self.assertEqual(json.loads(version.reload().data), original)

	def test_repeated_child_rows_reuse_only_projection_local_field_decisions(self):
		data = self.child_history()
		data["added"] *= 100
		self.protect("CRM Contacts", "phone")
		# Observe real native field decisions; no authority result is replaced.
		with patch.object(history, "_readable_fields", wraps=history._readable_fields) as observed:
			result = self.project(data)
			self.assertEqual(len(result["added"]), 100)
			self.assertNotIn("PRIVATE-", frappe.as_json(result))
			self.assertEqual([call.args[0] for call in observed.call_args_list], ["CRM Deal", "CRM Contacts"])
			observed.reset_mock()
			self.protect("CRM Deal", "contacts")
			self.assertIsNone(self.project(data))
			self.assertEqual([call.args[0] for call in observed.call_args_list], ["CRM Deal"])

	def test_child_permlevel_and_parent_table_masks_both_apply(self):
		data = self.child_history()
		self.protect("CRM Contacts", "phone", "permlevel", 9)
		self.assertNotIn("PHONE", frappe.as_json(self.project(data)))
		self.protect("CRM Deal", "contacts")
		self.assertIsNone(self.project(data))

	def test_denied_only_child_does_not_expose_row_identity(self):
		self.protect("CRM Contacts", "phone")
		data = {"added": [["contacts", {"name": "PRIVATE-ROW", "phone": "PRIVATE-PHONE"}]]}
		self.assertIsNone(self.project(data))

	def test_link_titles_cannot_bypass_current_target_title_mask(self):
		make_property_setter(
			"CRM Organization", None, "show_title_field_in_link", 1, "Check", for_doctype=True
		)
		make_property_setter(
			"CRM Organization", None, "title_field", "organization_name", "Data", for_doctype=True
		)
		self.protect("CRM Organization", "organization_name")
		result = self.project({"changed": [["organization", "PRIVATE-OLD-TITLE", "PRIVATE-NEW-TITLE"]]})
		self.assertEqual(result["changed"], [["organization", "", ""]])
		self.assertEqual(
			history._value(frappe._dict(fieldtype="Dynamic Link"), "PRIVATE-UNRESOLVABLE", self.user), ""
		)

	def test_native_legacy_link_titles_stay_private_after_display_metadata_changes(self):
		secret = "HISTORICAL-TITLE-" + self.key
		# Native field naming synchronizes organization_name to the document ID
		# on every validation. Configure independent naming through actual metadata
		# so a historical display title is genuinely distinct from its target ID.
		make_property_setter("CRM Organization", None, "autoname", "hash", "Data", for_doctype=True)
		make_property_setter(
			"CRM Organization", None, "title_field", "organization_name", "Data", for_doctype=True
		)
		make_property_setter(
			"CRM Organization", None, "show_title_field_in_link", 1, "Check", for_doctype=True
		)
		frappe.clear_cache(doctype="CRM Organization")
		meta = frappe.get_meta("CRM Organization", cached=False)
		self.assertEqual(meta.autoname, "hash")
		self.assertEqual(meta.get_title_field(), "organization_name")
		self.assertEqual(meta.show_title_field_in_link, 1)
		self.assertEqual(frappe.get_meta("CRM Deal").get_field("organization").fieldtype, "Link")
		organization = frappe.get_doc(
			{"doctype": "CRM Organization", "organization_name": secret, "currency": "USD"}
		).insert(set_name="public-org-" + self.key)
		self.assertEqual(organization.reload().organization_name, secret)
		self.assertEqual(
			frappe.db.get_value("CRM Organization", organization.name, "organization_name"), secret
		)
		self.deal.organization = organization.name
		self.deal.save(ignore_version=False)
		self.deal.reload().organization = None
		self.deal.probability = 67
		self.deal.save(ignore_version=False)
		stored = self.stored(self.deal)
		self.assertIn(secret, frappe.as_json(stored))
		self.protect("CRM Organization", "organization_name")
		for display, title in ((0, "organization_name"), (1, "website")):
			with self.subTest(display=display, title=title):
				frappe.set_user("Administrator")
				make_property_setter(
					"CRM Organization", None, "show_title_field_in_link", display, "Check", for_doctype=True
				)
				make_property_setter("CRM Organization", None, "title_field", title, "Data", for_doctype=True)
				frappe.clear_cache(doctype="CRM Organization")
				meta = frappe.get_meta("CRM Organization", cached=False)
				self.assertEqual((meta.show_title_field_in_link, meta.get_title_field()), (display, title))
				frappe.set_user(self.user)
				with patch.dict(frappe.response, {"docs": []}, clear=True):
					load.getdoc("CRM Deal", self.deal.name)
					self.assertNotIn(secret, frappe.as_json(dict(frappe.response)))
				frappe.set_user("Administrator")
				self.assertNotIn(
					secret,
					frappe.as_json(
						document_follow.get_version("CRM Deal", self.deal.name, "Hourly", self.user)
					),
				)
		self.assertEqual(self.stored(self.deal), stored)

	def test_creation_stays_renderable_without_disclosing_arbitrary_source_link(self):
		data = {
			"creation": str(now_datetime()),
			"created_by": "Administrator",
			"updater_reference": {
				"doctype": "Data Import",
				"docname": "PRIVATE-IMPORT",
				"label": "<script>PRIVATE-SOURCE</script>",
			},
			"audit_user": "Operator <reviewed>",
		}
		result = self.project(data)
		self.assertEqual(result["created_by"], "Administrator")
		self.assertEqual(set(result["updater_reference"]), {"label"})
		self.assertNotIn("PRIVATE-", frappe.as_json(result))
		self.assertEqual(result["audit_user"], "Operator &lt;reviewed&gt;")

	def test_malformed_unknown_and_oversized_diffs_have_no_raw_fallback(self):
		data = {
			"changed": [
				None,
				[],
				["probability", {"secret": "PRIVATE-NESTED"}, 20],
				["missing_field", "", "PRIVATE-UNKNOWN"],
				["probability", 10, 20],
			],
			"added": [["contacts", {"doctype": "Wrong child", "full_name": "PRIVATE-WRONG"}]],
			"comment": "PRIVATE-COMMENT",
			"extra": "PRIVATE-EXTRA",
		}
		result = self.project(data)
		self.assertEqual(result["changed"], [["probability", 10, 20]])
		self.assertNotIn("PRIVATE-", frappe.as_json(result))
		self.assertIsNone(self.project({"changed": [["probability", 0, 1]] * (history.MAX_CHANGES + 1)}))
		self.assertIsNone(self.project([]))

	def test_non_crm_history_is_untouched(self):
		data = {"changed": [["subject", "old", "new"]], "other_native_key": True}
		self.assertIs(history.project("ToDo", "unrelated", data, self.user), data)
