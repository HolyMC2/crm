"""Native pipeline contract: normal controllers, lists, permission hooks and migration."""

import copy
import datetime
import json
from contextlib import contextmanager
from types import SimpleNamespace
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import add_days, add_to_date, get_datetime, getdate, now_datetime, nowdate

from crm.api import follow_up_outcomes as api
from crm.api.dashboard import get_pipeline_funnel
from crm.lead import settings as prospect_settings
from crm.pipeline.api import get_pipelines, save_pipeline
from crm.pipeline.constants import NEXT_ACTIVITY_FIELDS, OPEN_TASK_STATUSES
from crm.pipeline.labels import pipeline_label, stage_label
from crm.pipeline.services import configuration, follow_up, outcomes, shop_sales
from crm.pipeline.services.configuration import LEGACY_PIPELINE, LEGACY_PIPELINE_NAME, default_pipeline
from crm.pipeline.services.migration import execute, preview
from crm.tests.test_deals import DealsListTestCase, open_deal_status
from crm.utils.doctypes import doctype_exists


class TestPipelineConfiguration(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		frappe.db.set_single_value("FCRM Settings", "currency", "USD")
		self.open = self.make_status("Open", 10)
		self.next = self.make_status("Ongoing", 40)
		self.other = self.make_status("Open", 20)
		self.a = self.make_pipeline([self.open, self.next])
		self.b = self.make_pipeline([self.other])

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		super().tearDown()

	def make_status(self, outcome, probability):
		return (
			frappe.get_doc(
				{
					"doctype": "CRM Deal Status",
					"deal_status": "Pipeline test " + frappe.generate_hash(length=10),
					"type": outcome,
					"probability": probability,
				}
			)
			.insert()
			.name
		)

	def make_pipeline(self, stages, **values):
		return frappe.get_doc(
			{
				"doctype": "CRM Pipeline",
				"pipeline_name": "Pipeline test " + frappe.generate_hash(length=8),
				"probability_policy": "Stage",
				"stages": [{"status": status, "probability": 30 + i * 10} for i, status in enumerate(stages)],
				**values,
			}
		).insert()

	def deal(self, pipeline=None, **values):
		return frappe.get_doc(
			{
				"doctype": "CRM Deal",
				"pipeline": pipeline or self.a.name,
				"deal_name": "Pipeline fixture",
				"currency": "USD",
				"deal_owner": "Administrator",
				"expected_deal_value": 100,
				"expected_closure_date": add_days(nowdate(), 7),
				**values,
			}
		).insert()

	def user(self):
		email = "pipeline-" + frappe.generate_hash(length=8) + "@example.invalid"
		frappe.get_doc(
			{
				"doctype": "User",
				"email": email,
				"first_name": "Pipeline seller",
				"send_welcome_email": 0,
				"roles": [{"role": "Sales User"}],
			}
		).insert(ignore_permissions=True)
		return email

	def test_two_pipelines_default_stages_and_invalid_cross_write(self):
		deal = self.deal()
		self.assertEqual(deal.status, self.open)
		self.assertEqual(deal.probability, 30)
		other = self.deal(self.b.name)
		self.assertEqual(other.status, self.other)
		deal.status = self.other
		with self.assertRaises(frappe.ValidationError):
			deal.save()

	def test_requirements_and_previous_stage_apply_to_native_writes(self):
		self.a.stages[1].required_fields = "next_step"
		self.a.stages[1].allowed_from = self.open
		self.a.save()
		deal = self.deal()
		deal.status = self.next
		with self.assertRaises(frappe.MandatoryError):
			deal.save()
		deal.reload()
		deal.status = self.next
		deal.next_step = "Confirm proposal"
		deal.save()
		self.assertEqual(deal.probability, 40)
		with self.assertRaises(frappe.ValidationError):
			self.deal(status=self.next, next_step="Cannot skip opening")

	def test_archived_stage_is_editable_but_no_new_entry(self):
		deal = self.deal(status=self.next)
		deal.reload()
		history = [
			(row.name, row.get("from"), row.to, row.from_date, row.to_date) for row in deal.status_change_log
		]
		self.a.stages[1].archived = 1
		self.a.save()
		deal.reload()
		deal.next_step = "Follow up historic work"
		deal.save()
		self.assertEqual(
			[
				(row.name, row.get("from"), row.to, row.from_date, row.to_date)
				for row in deal.status_change_log
			],
			history,
		)
		with self.assertRaises(frappe.ValidationError):
			self.deal(status=self.next)
		self.a.stages.pop()
		with self.assertRaises(frappe.ValidationError):
			self.a.save()

	def test_global_hide_leaves_pickers_but_keeps_server_writes_working(self):
		deal = self.deal(status=self.next)
		frappe.db.set_value("CRM Deal Status", self.next, "hidden", 1)
		visible = next(row for row in get_pipelines() if row.name == self.a.name)
		self.assertTrue(next(row for row in visible.stages if row["name"] == self.next)["archived"])
		deal.next_step = "Retain existing hidden stage"
		deal.save()
		# Integrations (taller spawn, storefront bridge) may still name a hidden alias.
		self.assertEqual(self.deal(status=self.next).status, self.next)
		# The default stage never picks a hidden status.
		frappe.db.set_value("CRM Deal Status", self.next, "hidden", 0)
		frappe.db.set_value("CRM Deal Status", self.open, "hidden", 1)
		self.assertNotEqual(self.deal().status, self.open)

	def test_status_created_after_seeding_is_accepted_by_compatibility_pipeline(self):
		# A seed can create a status without after_insert (e.g. SQL or fixtures).
		name = "Late stage " + frappe.generate_hash(length=10)
		frappe.db.sql(
			"INSERT INTO `tabCRM Deal Status` (name, deal_status, type, probability, creation, modified)"
			" VALUES (%s, %s, 'Open', 25, NOW(), NOW())",
			(name, name),
		)
		legacy = frappe.get_doc("CRM Pipeline", LEGACY_PIPELINE)
		self.assertNotIn(name, [row.status for row in legacy.stages])
		deal = self.deal(LEGACY_PIPELINE, status=name)
		self.assertEqual(deal.status, name)
		deal.next_step = "Keep working"
		deal.save()
		# Explicit pipelines stay strict.
		with self.assertRaises(frappe.ValidationError):
			self.deal(self.a.name, status=name)
		from crm.pipeline.services.configuration import sync_legacy_statuses

		sync_legacy_statuses()
		legacy.reload()
		self.assertIn(name, [row.status for row in legacy.stages])

	def test_hidden_status_joins_compatibility_pipeline_unarchived(self):
		status = frappe.get_doc(
			{
				"doctype": "CRM Deal Status",
				"deal_status": "Pipeline alias " + frappe.generate_hash(length=10),
				"type": "Open",
				"hidden": 1,
			}
		).insert()
		legacy = frappe.get_doc("CRM Pipeline", LEGACY_PIPELINE)
		self.assertFalse(next(row for row in legacy.stages if row.status == status.name).archived)
		self.assertEqual(self.deal(LEGACY_PIPELINE, status=status.name).status, status.name)

	def test_pipeline_archive_keeps_existing_record(self):
		deal = self.deal()
		self.a.archived = 1
		self.a.save()
		deal.reload()
		deal.next_step = "Still editable"
		deal.save()
		with self.assertRaises(frappe.ValidationError):
			self.deal()

	def test_manual_zero_and_stage_probability(self):
		self.a.probability_policy = "Manual"
		self.a.save()
		deal = self.deal(probability=0)
		self.assertEqual(deal.probability, 0)
		deal.status = self.next
		deal.save()
		self.assertEqual(deal.probability, 0)

	def test_role_denied_on_discovery_list_document_and_write(self):
		user = self.user()
		self.a.append("roles", {"role": "System Manager"})
		self.a.save()
		deal = self.deal(deal_owner=user)
		frappe.set_user(user)
		self.assertNotIn(self.a.name, [row.name for row in get_pipelines()])
		self.assertNotIn(deal.name, frappe.get_list("CRM Deal", pluck="name"))
		self.assertFalse(frappe.has_permission("CRM Deal", "read", doc=deal))
		with self.assertRaises(frappe.PermissionError):
			self.deal()
		with self.assertRaises(frappe.PermissionError):
			deal.pipeline = self.b.name
			deal.status = self.other
			deal.save(ignore_permissions=True)

	def test_native_pipeline_read_continues_to_role_and_record_permissions(self):
		user = self.user()
		frappe.set_user(user)
		self.assertTrue(frappe.has_permission("CRM Pipeline", "read", doc=self.a.name))
		self.assertFalse(frappe.has_permission("CRM Pipeline", "write", doc=self.a.name))
		self.assertFalse(frappe.has_permission("CRM Pipeline", "create"))
		self.assertIn(self.a.name, frappe.get_list("CRM Pipeline", pluck="name"))
		frappe.get_doc("CRM Pipeline", self.a.name).check_permission("read")
		frappe.set_user("Administrator")
		self.a.append("roles", {"role": "System Manager"})
		self.a.save()
		frappe.set_user(user)
		self.assertFalse(frappe.has_permission("CRM Pipeline", "read", doc=self.a.name))
		self.assertNotIn(self.a.name, frappe.get_list("CRM Pipeline", pluck="name"))
		with self.assertRaises(frappe.PermissionError):
			frappe.get_doc("CRM Pipeline", self.a.name).check_permission("read")

	def test_transition_role_is_server_enforced(self):
		user = self.user()
		self.a.stages[1].transition_roles = "Sales Manager"
		self.a.save()
		deal = self.deal(deal_owner=user)
		frappe.set_user(user)
		deal.status = self.next
		with self.assertRaises(frappe.PermissionError):
			deal.save()

	def test_everyone_share_cannot_bypass_pipeline_or_document_permissions(self):
		user = self.user()
		deal = self.deal()
		frappe.share.add("CRM Deal", deal.name, everyone=1, read=1)
		frappe.set_user(user)
		self.assertIn(deal.name, frappe.share.get_shared("CRM Deal"))
		self.assertTrue(frappe.has_permission("CRM Deal", "read", doc=deal))
		frappe.set_user("Administrator")
		self.a.append("roles", {"role": "System Manager"})
		self.a.save()
		frappe.set_user(user)
		self.assertNotIn(deal.name, frappe.share.get_shared("CRM Deal"))
		self.assertNotIn(deal.name, frappe.get_list("CRM Deal", pluck="name"))
		self.assertFalse(frappe.has_permission("CRM Deal", "read", doc=deal))

	def test_share_hooks_cannot_widen_and_fail_closed(self):
		user = self.user()
		shared = self.deal()
		unshared = self.deal(self.b.name)
		frappe.share.add("CRM Deal", shared.name, user=user, read=1)
		original_hooks = frappe.get_hooks
		original_attr = frappe.get_attr

		def hooks(key=None, *args, **kwargs):
			if key == "filter_shared_documents":
				return {"CRM Deal": ["test.shared_filter"]}
			return original_hooks(key, *args, **kwargs)

		def widening(**kwargs):
			return [*kwargs["names"], unshared.name]

		def failing(**kwargs):
			raise RuntimeError("permission filter failed")

		with patch("frappe.get_hooks", side_effect=hooks):
			with patch(
				"frappe.get_attr",
				side_effect=lambda name: widening if name == "test.shared_filter" else original_attr(name),
			):
				self.assertEqual(frappe.share.get_shared("CRM Deal", user), [shared.name])
			with patch(
				"frappe.get_attr",
				side_effect=lambda name: failing if name == "test.shared_filter" else original_attr(name),
			):
				# The framework fails closed per call: no rows, a deferred Error Log.
				self.assertEqual(frappe.share.get_shared("CRM Deal", user), [])

	def test_unsupported_framework_fails_crm_request_and_configuration(self):
		from crm.permissions import framework

		with (
			patch.object(frappe.share, "FILTER_SHARED_DOCUMENTS_VERSION", 0, create=True),
			patch.dict(frappe.local.form_dict, {"doctype": "CRM Deal"}, clear=True),
		):
			with self.assertRaises(frappe.PermissionError):
				framework.check_request()
			with self.assertRaises(frappe.PermissionError):
				self.make_pipeline([self.open])

	def test_unsupported_framework_still_seeds_pipelines_during_migrate(self):
		with (
			patch.object(frappe.share, "FILTER_SHARED_DOCUMENTS_VERSION", 0, create=True),
			patch.dict(frappe.flags, {"in_migrate": True}),
		):
			self.assertTrue(self.make_pipeline([self.open]).name)

	def test_legacy_mapping_is_previewable_idempotent_and_preserves_history(self):
		deal = self.deal(probability=0)
		frappe.db.set_value("CRM Deal", deal.name, "pipeline", None, update_modified=False)
		deal.reload()
		before = copy.deepcopy(deal.as_dict())
		self.assertGreaterEqual(preview()["records_to_map"]["CRM Deal"], 1)
		execute()
		deal.reload()
		self.assertEqual(deal.pipeline, LEGACY_PIPELINE)
		for field in ("status", "modified", "probability", "currency", "status_change_log"):
			self.assertEqual(deal.as_dict()[field], before[field])
		self.assertEqual(execute()["before"]["records_to_map"], {"CRM Lead": 0, "CRM Deal": 0})

	def test_legacy_mapping_holds_unknown_stage_ids_without_aborting(self):
		deal = self.deal()
		orphan = "Retired stage " + frappe.generate_hash(length=8)
		frappe.db.set_value(
			"CRM Deal", deal.name, {"pipeline": None, "status": orphan}, update_modified=False
		)
		mapped = self.deal()
		frappe.db.set_value("CRM Deal", mapped.name, "pipeline", None, update_modified=False)
		result = execute()
		self.assertGreaterEqual(result["held_for_review"], 1)
		self.assertIn(orphan, result["before"]["unmapped_statuses"])
		self.assertEqual(frappe.db.get_value("CRM Deal", deal.name, ["pipeline", "status"]), (None, orphan))
		self.assertEqual(frappe.db.get_value("CRM Deal", mapped.name, "pipeline"), LEGACY_PIPELINE)
		self.assertTrue(frappe.db.exists("Error Log", {"method": "CRM pipeline mapping needs review"}))

	def test_new_global_stage_is_added_only_to_compatibility_pipeline(self):
		status = self.make_status("Ongoing", 55)
		legacy = frappe.get_doc("CRM Pipeline", LEGACY_PIPELINE)
		self.assertIn(status, [row.status for row in legacy.stages])
		self.assertNotIn(status, [row.status for row in self.a.stages])

	def test_stale_settings_save_is_rejected(self):
		data = self.a.as_dict()
		data["modified"] = "2000-01-01 00:00:00"
		with self.assertRaises(frappe.TimestampMismatchError):
			save_pipeline(data)

	def test_only_one_default_per_scope(self):
		self.a.is_default = 1
		with self.assertRaises(frappe.ValidationError):
			self.a.save()

	def test_record_save_never_takes_an_exclusive_pipeline_lock(self):
		deal = self.deal()
		queries = []
		sql = frappe.db.sql

		def spy(query, *args, **kwargs):
			queries.append(str(query))
			return sql(query, *args, **kwargs)

		deal.next_step = "Call back"
		with patch.object(frappe.db, "sql", side_effect=spy):
			deal.save()
		pipeline_locks = [q for q in queries if "tabCRM Pipeline" in q and "FOR UPDATE" in q.upper()]
		self.assertEqual(pipeline_locks, [])
		self.assertTrue(any("tabCRM Pipeline" in q and "SHARE" in q.upper() for q in queries))

	def test_lead_target_pipeline_does_not_replace_lead_status(self):
		lead = frappe.get_doc(
			{"doctype": "CRM Lead", "first_name": "Pipeline prospect", "pipeline": self.b.name}
		).insert()
		self.assertEqual(lead.pipeline, self.b.name)
		self.assertEqual(lead.status, "New")


RULE = "quote_followup"


class FollowUpTestCase(IntegrationTestCase):
	"""Fixtures are owned by the test: tasks are removed before the records they point at, or the dynamic links from CRM Task block those deletes."""

	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		self.deals: list[str] = []
		self.sources: list[str] = []
		self.users: list[str] = []

	def tearDown(self):
		frappe.set_user("Administrator")
		for deal in self.deals:
			for name in frappe.get_all(
				"CRM Task", filters={"reference_doctype": "CRM Deal", "reference_docname": deal}, pluck="name"
			):
				frappe.delete_doc("CRM Task", name, force=True, ignore_missing=True)
		for name in self.sources:
			frappe.delete_doc("ToDo", name, force=True, ignore_missing=True)
		for name in self.deals:
			frappe.delete_doc("CRM Deal", name, force=True, ignore_missing=True)
		for name in self.users:
			frappe.delete_doc("User", name, force=True, ignore_missing=True)
		super().tearDown()

	def make_deal(self) -> str:
		deal = frappe.get_doc(
			{
				"doctype": "CRM Deal",
				"status": open_deal_status(),
				"deal_owner": "Administrator",
				# Sites with FCRM forecasting enabled hard-require these.
				"expected_deal_value": 100,
				"expected_closure_date": add_to_date(nowdate(), days=30),
			}
		)
		deal.flags.ignore_permissions = True
		deal.insert()
		self.deals.append(deal.name)
		return deal.name

	def make_source(self) -> str:
		todo = frappe.get_doc({"doctype": "ToDo", "description": "ZZ follow-up source"})
		todo.flags.ignore_permissions = True
		todo.insert()
		self.sources.append(todo.name)
		return todo.name

	def make_user(self, enabled: bool = True, role: str = "Sales User") -> str:
		"""A staff owner: enabled, System User, holding a desk role."""
		email = f"zz-followup-{frappe.generate_hash(length=8)}@example.invalid"
		user = frappe.get_doc(
			{
				"doctype": "User",
				"email": email,
				"first_name": "ZZ Follow Up",
				"user_type": "System User",
				"send_welcome_email": 0,
				"roles": [{"role": role}] if role else [],
			}
		)
		user.flags.no_welcome_mail = True
		user.insert(ignore_permissions=True)
		self.users.append(email)
		if role:
			self.assertEqual(
				frappe.db.get_value("User", email, "user_type"),
				"System User",
				f"{role} must grant desk access for this fixture to model a staff owner",
			)
		if not enabled:
			frappe.db.set_value("User", email, "enabled", 0)
		return email

	def slot(self, source: str, rule: str = RULE) -> str:
		return f"ToDo:{source}:{rule}"

	def upsert(
		self, deal: str, source: str, *, occurrence: str, title="Confirmar cotizacion", days=2, **kwargs
	):
		return follow_up.upsert(
			reference_doctype="CRM Deal",
			reference_name=deal,
			slot=kwargs.pop("slot", self.slot(source)),
			occurrence=occurrence,
			title=title,
			due=add_to_date(get_datetime(), days=days) if days is not None else None,
			source_doctype="ToDo",
			source_name=source,
			**kwargs,
		)

	def open_of(self, slot: str) -> list[str]:
		return [
			str(name)
			for name in frappe.get_all(
				"CRM Task",
				filters={"automation_slot": slot, "status": ["in", OPEN_TASK_STATUSES]},
				pluck="name",
			)
		]

	def task(self, name: str) -> dict:
		return frappe.db.get_value(
			"CRM Task",
			name,
			[
				"title",
				"status",
				"due_date",
				"assigned_to",
				"activity_type",
				"automation_slot",
				"automation_occurrence",
				"automation_values",
				"description",
			],
			as_dict=True,
		)

	def stored(self, deal: str) -> dict:
		return frappe.db.get_value("CRM Deal", deal, NEXT_ACTIVITY_FIELDS, as_dict=True)

	def lock_holder(self, key: str) -> int:
		row = frappe.db.sql("SELECT IS_USED_LOCK(%s) = CONNECTION_ID()", (key,))
		return int(row[0][0] or 0)

	def test_retrying_one_occurrence_keeps_a_single_task(self):
		deal, source = self.make_deal(), self.make_source()

		created = self.upsert(deal, source, occurrence="evt-1")
		retried = self.upsert(deal, source, occurrence="evt-1", title="Confirmar cotizacion revisada")

		self.assertEqual(created["action"], "created")
		self.assertEqual(retried["action"], "updated")
		self.assertEqual(retried["name"], created["name"])
		self.assertEqual(retried["superseded"], [])
		self.assertEqual(self.open_of(self.slot(source)), [created["name"]])
		self.assertEqual(self.task(created["name"]).title, "Confirmar cotizacion revisada")

	def test_identical_reconciliation_does_not_resave_the_task(self):
		deal, source = self.make_deal(), self.make_source()
		created = self.upsert(deal, source, occurrence="evt-fixed", days=None)
		before = frappe.db.get_value("CRM Task", created["name"], "modified")
		retried = self.upsert(deal, source, occurrence="evt-fixed", days=None)
		self.assertEqual(retried["action"], "reused")
		self.assertFalse(retried["human_edited"])
		self.assertEqual(frappe.db.get_value("CRM Task", created["name"], "modified"), before)

	def test_a_new_occurrence_supersedes_the_open_task(self):
		deal, source = self.make_deal(), self.make_source()

		first = self.upsert(deal, source, occurrence="evt-1")
		second = self.upsert(deal, source, occurrence="evt-2", title="Confirmar cotizacion v2")

		self.assertEqual(second["action"], "superseded")
		self.assertEqual(second["superseded"], [first["name"]])
		self.assertNotEqual(second["name"], first["name"])
		self.assertEqual(self.open_of(self.slot(source)), [second["name"]])

		cancelled = self.task(first["name"])
		self.assertEqual(cancelled.status, "Canceled")
		# Provenance survives the supersession: the audit trail is the point.
		self.assertEqual(cancelled.automation_slot, self.slot(source))
		self.assertEqual(cancelled.automation_occurrence, "evt-1")

	def test_two_sources_on_one_deal_stay_independent(self):
		deal = self.make_deal()
		first_source, second_source = self.make_source(), self.make_source()

		first = self.upsert(deal, first_source, occurrence="evt-1", title="Confirmar refaccion", days=1)
		second = self.upsert(deal, second_source, occurrence="evt-2", title="Confirmar cotizacion", days=3)

		self.assertNotEqual(first["name"], second["name"])
		self.assertEqual(self.open_of(self.slot(first_source)), [first["name"]])
		self.assertEqual(self.open_of(self.slot(second_source)), [second["name"]])

		follow_up.complete(slot=self.slot(first_source))

		self.assertEqual(self.open_of(self.slot(first_source)), [])
		self.assertEqual(self.open_of(self.slot(second_source)), [second["name"]])

	def test_a_settled_task_is_never_reopened(self):
		deal, source = self.make_deal(), self.make_source()
		first = self.upsert(deal, source, occurrence="evt-1")
		follow_up.complete(slot=self.slot(source))

		again = self.upsert(deal, source, occurrence="evt-1")

		self.assertEqual(again["action"], "created")
		self.assertNotEqual(again["name"], first["name"])
		self.assertEqual(self.task(first["name"]).status, "Done")

	def test_a_human_edited_task_keeps_its_values(self):
		deal, source = self.make_deal(), self.make_source()
		created = self.upsert(deal, source, occurrence="evt-1")

		doc = frappe.get_doc("CRM Task", created["name"])
		doc.title = "Hablar con el cliente el viernes"
		doc.due_date = add_to_date(get_datetime(), days=9)
		doc.save(ignore_permissions=True)

		reused = self.upsert(deal, source, occurrence="evt-1", title="Confirmar cotizacion", days=2)

		self.assertEqual(reused["action"], "reused")
		self.assertTrue(reused["human_edited"])
		self.assertEqual(reused["name"], created["name"])
		row = self.task(created["name"])
		self.assertEqual(row.title, "Hablar con el cliente el viernes")
		self.assertEqual(get_datetime(row.due_date), get_datetime(doc.due_date))

	def test_reassign_moves_an_untouched_task_and_is_refused_after_a_human_edit(self):
		deal, source = self.make_deal(), self.make_source()
		owner, other = self.make_user(), self.make_user()
		created = self.upsert(deal, source, occurrence="evt-1", owner=owner)

		moved = follow_up.reassign(slot=self.slot(source), owner=other)

		self.assertEqual(moved["reassigned"], [created["name"]])
		self.assertEqual(moved["kept"], [])
		self.assertEqual(self.task(created["name"]).assigned_to, other)

		doc = frappe.get_doc("CRM Task", created["name"])
		doc.assigned_to = owner
		doc.save(ignore_permissions=True)

		refused = follow_up.reassign(slot=self.slot(source), owner=other)

		self.assertEqual(refused["reassigned"], [])
		self.assertEqual(refused["kept"], [created["name"]])
		self.assertEqual(self.task(created["name"]).assigned_to, owner)

	def test_upsert_clearing_owner_does_not_hit_timestamp_mismatch(self):
		deal, source = self.make_deal(), self.make_source()
		owner = self.make_user()
		created = self.upsert(deal, source, occurrence="evt-1", owner=owner)
		self.assertEqual(self.task(created["name"]).assigned_to, owner)

		updated = self.upsert(deal, source, occurrence="evt-1", owner=None)

		self.assertEqual(updated["action"], "updated")
		self.assertEqual(updated["name"], created["name"])
		self.assertFalse(self.task(created["name"]).assigned_to)

	def test_complete_marks_done_and_keeps_the_note(self):
		deal, source = self.make_deal(), self.make_source()
		created = self.upsert(deal, source, occurrence="evt-1")

		closed = follow_up.complete(slot=self.slot(source), note="Cliente autorizo por telefono")

		self.assertEqual(closed["closed"], [created["name"]])
		row = self.task(created["name"])
		self.assertEqual(row.status, "Done")
		self.assertIn("Cliente autorizo por telefono", row.description)

	def test_complete_with_outcome_canceled_marks_canceled(self):
		deal, source = self.make_deal(), self.make_source()
		created = self.upsert(deal, source, occurrence="evt-1")

		closed = follow_up.complete(slot=self.slot(source), outcome="Canceled")

		self.assertEqual(closed["closed"], [created["name"]])
		self.assertEqual(self.task(created["name"]).status, "Canceled")

	def test_complete_of_one_occurrence_leaves_the_others(self):
		deal, source = self.make_deal(), self.make_source()
		created = self.upsert(deal, source, occurrence="evt-1")

		untouched = follow_up.complete(slot=self.slot(source), occurrence="evt-other")

		self.assertEqual(untouched["closed"], [])
		self.assertEqual(self.open_of(self.slot(source)), [created["name"]])

	def test_an_unknown_outcome_is_rejected(self):
		deal, source = self.make_deal(), self.make_source()
		self.upsert(deal, source, occurrence="evt-1")

		with self.assertRaises(frappe.ValidationError):
			follow_up.complete(slot=self.slot(source), outcome="Archivada")

	def test_open_tasks_answers_per_source(self):
		deal = self.make_deal()
		first_source, second_source = self.make_source(), self.make_source()
		first = self.upsert(deal, first_source, occurrence="evt-1", title="Confirmar refaccion")
		self.upsert(deal, second_source, occurrence="evt-2")

		listed = follow_up.open_tasks(source_doctype="ToDo", source_name=first_source)

		self.assertEqual([row["name"] for row in listed], [first["name"]])
		self.assertEqual(listed[0]["slot"], self.slot(first_source))
		self.assertEqual(listed[0]["occurrence"], "evt-1")
		self.assertEqual(listed[0]["title"], "Confirmar refaccion")
		self.assertFalse(listed[0]["human_edited"])

		doc = frappe.get_doc("CRM Task", first["name"])
		doc.title = "Confirmar refaccion con el proveedor"
		doc.save(ignore_permissions=True)

		self.assertTrue(
			follow_up.open_tasks(source_doctype="ToDo", source_name=first_source)[0]["human_edited"]
		)

	def test_open_tasks_ignores_settled_and_human_tasks(self):
		deal, source = self.make_deal(), self.make_source()
		created = self.upsert(deal, source, occurrence="evt-1")
		human = frappe.get_doc(
			{
				"doctype": "CRM Task",
				"title": "Tarea escrita a mano",
				"status": "Todo",
				"reference_doctype": "CRM Deal",
				"reference_docname": deal,
			}
		)
		human.flags.ignore_permissions = True
		human.insert()

		listed = follow_up.open_tasks(source_doctype="ToDo", source_name=source)
		self.assertEqual([row["name"] for row in listed], [created["name"]])

		follow_up.complete(slot=self.slot(source))
		self.assertEqual(follow_up.open_tasks(source_doctype="ToDo", source_name=source), [])

	def test_the_deal_next_activity_follows_the_automated_task(self):
		deal, source = self.make_deal(), self.make_source()

		created = self.upsert(
			deal, source, occurrence="evt-1", title="Avisar equipo listo", activity_type="WhatsApp"
		)

		stored = self.stored(deal)
		self.assertEqual(stored.next_activity_task, created["name"])
		self.assertEqual(stored.next_activity_title, "Avisar equipo listo")
		self.assertEqual(stored.next_activity_type, "WhatsApp")

		follow_up.complete(slot=self.slot(source))

		self.assertEqual(dict(self.stored(deal)), dict.fromkeys(NEXT_ACTIVITY_FIELDS, None))

	def test_superseding_moves_the_projection_to_the_new_task(self):
		deal, source = self.make_deal(), self.make_source()
		self.upsert(deal, source, occurrence="evt-1", days=1)

		second = self.upsert(deal, source, occurrence="evt-2", title="Confirmar cotizacion v2", days=4)

		self.assertEqual(self.stored(deal).next_activity_task, second["name"])

	def test_an_invalid_owner_is_skipped_not_assigned(self):
		deal, source = self.make_deal(), self.make_source()

		unknown = self.upsert(deal, source, occurrence="evt-1", owner="zz-nobody@example.invalid")

		self.assertEqual(unknown["owner_skipped"], "zz-nobody@example.invalid")
		self.assertIsNone(self.task(unknown["name"]).assigned_to)

		disabled = self.make_user(enabled=False)
		second = self.upsert(deal, source, occurrence="evt-2", owner=disabled)

		self.assertEqual(second["owner_skipped"], disabled)
		self.assertIsNone(self.task(second["name"]).assigned_to)
		self.assertEqual(
			follow_up.reassign(slot=self.slot(source), owner=disabled)["owner_skipped"], disabled
		)

	def test_a_portal_user_never_receives_a_staff_follow_up(self):
		"""A Website User is a customer account: it must not hold staff work."""
		deal, source = self.make_deal(), self.make_source()
		portal = self.make_user(role="")
		frappe.db.set_value("User", portal, "user_type", "Website User")

		created = self.upsert(deal, source, occurrence="evt-1", owner=portal)

		self.assertEqual(created["owner_skipped"], portal)
		self.assertIsNone(self.task(created["name"]).assigned_to)

	def test_a_skipped_owner_does_not_drop_the_current_assignee(self):
		deal, source = self.make_deal(), self.make_source()
		owner = self.make_user()
		created = self.upsert(deal, source, occurrence="evt-1", owner=owner)

		self.upsert(deal, source, occurrence="evt-1", owner="zz-nobody@example.invalid")

		self.assertEqual(self.task(created["name"]).assigned_to, owner)

	def test_a_reference_outside_lead_and_deal_is_rejected(self):
		source = self.make_source()
		with self.assertRaises(frappe.ValidationError):
			follow_up.upsert(
				reference_doctype="Contact",
				reference_name="whoever",
				slot=self.slot(source),
				occurrence="evt-1",
				title="Confirmar cotizacion",
			)

	def test_an_unknown_activity_type_is_rejected(self):
		deal, source = self.make_deal(), self.make_source()
		with self.assertRaises(frappe.ValidationError):
			self.upsert(deal, source, occurrence="evt-1", activity_type="Telepatia")

	def test_a_caller_without_write_access_is_refused_unless_it_is_trusted(self):
		deal, source = self.make_deal(), self.make_source()
		outsider = self.make_user()

		frappe.set_user(outsider)
		try:
			with self.assertRaises(frappe.PermissionError):
				self.upsert(deal, source, occurrence="evt-1")
			trusted = self.upsert(deal, source, occurrence="evt-1", ignore_permissions=True)
		finally:
			frappe.set_user("Administrator")

		self.assertEqual(trusted["action"], "created")

	def test_the_written_values_are_recorded_for_edit_detection(self):
		deal, source = self.make_deal(), self.make_source()
		created = self.upsert(deal, source, occurrence="evt-1", title="Confirmar cotizacion")

		written = json.loads(self.task(created["name"]).automation_values)

		self.assertEqual(written["title"], "Confirmar cotizacion")
		self.assertEqual(written["activity_type"], "Task")
		self.assertIsNone(written["assigned_to"])

	def test_the_slot_lock_is_held_for_the_whole_call(self):
		"""GET_LOCK is per connection, so one process cannot run two real callers."""
		deal, source = self.make_deal(), self.make_source()
		slot = self.slot(source)
		key = follow_up._lock_key(slot)

		self.assertEqual(self.lock_holder(key), 0)
		with follow_up.slot_lock(slot):
			self.assertEqual(self.lock_holder(key), 1)
		self.assertEqual(self.lock_holder(key), 0)

		self.upsert(deal, source, occurrence="evt-1")
		self.assertEqual(self.lock_holder(key), 0)

	def test_a_slot_held_elsewhere_refuses_instead_of_duplicating(self):
		deal, source = self.make_deal(), self.make_source()
		real_sql = frappe.db.sql

		def busy(query, *args, **kwargs):
			if isinstance(query, str) and query.startswith("SELECT GET_LOCK"):
				return ((0,),)
			return real_sql(query, *args, **kwargs)

		with patch.object(frappe.db, "sql", side_effect=busy):
			with self.assertRaises(frappe.TimestampMismatchError):
				self.upsert(deal, source, occurrence="evt-1")

		self.assertEqual(self.open_of(self.slot(source)), [])


class TestFollowUpSourceContract(FollowUpTestCase):
	"""The small contract between CRM and the app that owns a task's source: automation-origin marker, recursion guard, field-level overrides and the routing of a person's edit or closure (docs/CRM_FOLLOWUP_TASK_API §6)."""

	def setUp(self):
		super().setUp()
		self.calls: list[dict] = []
		self.answer: dict = {}
		self.raise_with: Exception | None = None
		self.on_call = None
		self.enterContext(patch.object(follow_up, "_source_handler", side_effect=self._handler_for))

	def _handler_for(self, source_doctype):
		return self._handler if source_doctype == "ToDo" else None

	def _handler(self, *, task, changes):
		self.calls.append({"task": task.name, "changes": dict(changes)})
		if self.on_call:
			self.on_call(task)
		if self.raise_with:
			raise self.raise_with
		return self.answer

	def person_edit(self, name, **values):
		doc = frappe.get_doc("CRM Task", name)
		doc.update(values)
		doc.save(ignore_permissions=True)
		return doc

	def test_the_automation_never_hears_its_own_writes(self):
		deal, source = self.make_deal(), self.make_source()
		created = self.upsert(deal, source, occurrence="evt-1")
		self.upsert(deal, source, occurrence="evt-1", title="Otro titulo", days=5)
		follow_up.reassign(slot=self.slot(source), owner=self.make_user())
		follow_up.complete(slot=self.slot(source))
		self.assertEqual(self.calls, [])
		self.assertEqual(self.task(created["name"]).status, "Done")

	def test_a_person_edit_is_routed_with_its_changes(self):
		deal, source = self.make_deal(), self.make_source()
		created = self.upsert(deal, source, occurrence="evt-1")
		new_due = add_to_date(get_datetime(), days=6)
		self.person_edit(created["name"], due_date=new_due)
		self.assertEqual(len(self.calls), 1)
		self.assertEqual(list(self.calls[0]["changes"]), ["due_date"])

	def test_a_person_closure_is_routed_and_moves_nothing_else(self):
		deal, source = self.make_deal(), self.make_source()
		created = self.upsert(deal, source, occurrence="evt-1")
		self.person_edit(created["name"], status="Done")
		self.assertEqual(self.calls[0]["changes"]["status"], ("Todo", "Done"))
		# Settled is settled: the rule's next event opens a fresh task instead.
		again = self.upsert(deal, source, occurrence="evt-1")
		self.assertNotEqual(again["name"], created["name"])

	def test_a_refusing_source_refuses_the_person_edit(self):
		deal, source = self.make_deal(), self.make_source()
		created = self.upsert(deal, source, occurrence="evt-1")
		self.raise_with = frappe.PermissionError("Sin permiso sobre la orden")
		with self.assertRaises(frappe.PermissionError):
			self.person_edit(created["name"], assigned_to=self.make_user())

	def test_the_same_task_is_not_routed_again_while_its_source_handles_it(self):
		deal, source = self.make_deal(), self.make_source()
		created = self.upsert(deal, source, occurrence="evt-1")

		def save_again(task):
			# A source that saves the task while handling it (not through the
			# service, so without the automation marker) must not loop.
			if len(self.calls) == 1:
				self.person_edit(task.name, title="Retitulada por la fuente")

		self.on_call = save_again
		self.person_edit(created["name"], due_date=add_to_date(get_datetime(), days=4))
		self.assertEqual(len(self.calls), 1)

	def test_field_level_override_keeps_only_the_edited_field(self):
		deal, source = self.make_deal(), self.make_source()
		created = self.upsert(deal, source, occurrence="evt-1", days=2)
		self.person_edit(created["name"], title="Llamar por la tarde")

		refreshed = self.upsert(deal, source, occurrence="evt-1", title="Confirmar cotizacion", days=7)

		self.assertEqual(refreshed["action"], "updated")
		self.assertEqual(refreshed["human_fields"], ["title"])
		row = self.task(created["name"])
		self.assertEqual(row.title, "Llamar por la tarde")
		# The date nobody touched keeps following the rule.
		self.assertEqual(get_datetime(row.due_date).date(), add_to_date(get_datetime(), days=7).date())
		# And the title stays the person's on the next refresh too.
		self.assertEqual(self.upsert(deal, source, occurrence="evt-1", days=7)["human_fields"], ["title"])

	def test_an_adopted_field_follows_the_rule_again(self):
		deal, source = self.make_deal(), self.make_source()
		created = self.upsert(deal, source, occurrence="evt-1", days=2)
		self.answer = {"adopt": ["due_date", "not_a_field"]}
		self.person_edit(created["name"], due_date=add_to_date(get_datetime(), days=5))

		self.assertEqual(
			follow_up.open_tasks(source_doctype="ToDo", source_name=source)[0]["human_fields"], []
		)
		refreshed = self.upsert(deal, source, occurrence="evt-1", days=9)
		self.assertEqual(
			get_datetime(self.task(created["name"]).due_date).date(),
			add_to_date(get_datetime(), days=9).date(),
		)
		self.assertFalse(refreshed["human_edited"])

	def test_reassign_is_per_field(self):
		deal, source = self.make_deal(), self.make_source()
		owner, other = self.make_user(), self.make_user()
		created = self.upsert(deal, source, occurrence="evt-1", owner=owner)
		self.person_edit(created["name"], title="Retitulada")

		moved = follow_up.reassign(slot=self.slot(source), owner=other)

		self.assertEqual(moved["reassigned"], [created["name"]])
		row = self.task(created["name"])
		self.assertEqual((row.assigned_to, row.title), (other, "Retitulada"))

	def test_a_task_without_a_source_handler_is_left_alone(self):
		deal, source = self.make_deal(), self.make_source()
		created = self.upsert(deal, source, occurrence="evt-1")
		with patch.object(follow_up, "_source_handler", return_value=None):
			self.person_edit(created["name"], title="Solo en CRM")
		self.assertEqual(self.calls, [])
		self.assertEqual(
			follow_up.open_tasks(source_doctype="ToDo", source_name=source)[0]["human_fields"], ["title"]
		)


# The contract class borrows FollowUpTestCase's fixtures, not its tests: those
# already run once in their own class.
for _name in [n for n in vars(FollowUpTestCase) if n.startswith("test_")]:
	setattr(TestFollowUpSourceContract, _name, None)

del _name


class TestPipelineLabels(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		self.lang = frappe.local.lang
		frappe.local.lang = "es"

	def tearDown(self):
		frappe.local.lang = self.lang
		super().tearDown()

	def test_the_pipeline_crm_creates_reads_in_spanish(self):
		self.assertEqual(pipeline_label(LEGACY_PIPELINE_NAME), "Ventas generales")

	def test_a_typed_pipeline_name_reads_as_typed(self):
		# «Repairs» has a catalog entry elsewhere; a manager's pipeline keeps its name.
		self.assertEqual(pipeline_label("Repairs"), "Repairs")
		self.assertEqual(pipeline_label("Mostrador"), "Mostrador")
		self.assertEqual(pipeline_label(None), "")

	def test_a_standard_stage_reads_in_spanish_while_the_doctype_is_translated(self):
		self.assertEqual(stage_label("Qualification"), "Calificación")
		self.assertEqual(stage_label("Qualification", translated=False), "Qualification")
		self.assertEqual(stage_label("Esperando recepción"), "Esperando recepción")

	def test_funnel_labels_are_translated_and_identities_stay_stored(self):
		if not frappe.db.exists("CRM Deal Status", "Qualification"):
			self.skipTest("this site has no standard «Qualification» stage")
		pipeline = frappe.get_doc(
			{
				"doctype": "CRM Pipeline",
				"pipeline_name": LEGACY_PIPELINE_NAME,
				"currency": "USD",
				"probability_policy": "Manual",
				"stages": [{"status": "Qualification", "probability": 10}],
			}
		).insert()
		funnel = get_pipeline_funnel(None, None, {"pipeline": pipeline.name})
		row = next(row for row in funnel["stages"] if row["status"] == "Qualification")
		self.assertEqual(row["stage"], "Calificación")
		self.assertEqual(row["pipeline"], pipeline.name)
		self.assertEqual(row["pipeline_name"], "Ventas generales")
		self.assertEqual(
			frappe.db.get_value("CRM Pipeline", pipeline.name, "pipeline_name"), LEGACY_PIPELINE_NAME
		)


@contextmanager
def reads(*tables):
	seen = []
	original = frappe.db.sql

	def counting(query, *args, **kwargs):
		if any(f"`tab{table}`" in str(query) for table in tables):
			seen.append(query)
		return original(query, *args, **kwargs)

	frappe.db.sql = counting
	try:
		yield seen
	finally:
		frappe.db.sql = original


def allowed_one_read_at_a_time(user):
	"""The answer allowed_pipeline_names gave before the rows were kept."""
	rows = frappe.get_all("CRM Pipeline", fields=["name", "sales_company"])
	if user == "Administrator" or "System Manager" in frappe.get_roles(user):
		return [row.name for row in rows]
	roles = set(frappe.get_roles(user))
	scopes = configuration._user_scopes(user)
	restricted = {}
	for row in frappe.get_all("CRM Pipeline Role", fields=["parent", "role"]):
		restricted.setdefault(row.parent, set()).add(row.role)
	return [
		row.name
		for row in rows
		if (not restricted.get(row.name) or restricted[row.name] & roles)
		and (not scopes["CRM Pipeline"] or row.name in scopes["CRM Pipeline"])
		and (not row.sales_company or not scopes["Company"] or row.sales_company in scopes["Company"])
	]


def install_probe(name):
	"""A custom Single DocType has no table of its own, so its insert runs no DDL and does not commit."""
	return frappe.get_doc(
		{
			"doctype": "DocType",
			"name": name,
			"module": "Custom",
			"custom": 1,
			"issingle": 1,
			"fields": [{"fieldname": "note", "fieldtype": "Data", "label": "Note"}],
			"permissions": [{"role": "System Manager", "read": 1, "write": 1}],
		}
	).insert(ignore_permissions=True)


class TestPipelineScopeReads(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		status = frappe.get_doc(
			{
				"doctype": "CRM Deal Status",
				"deal_status": "Scope reads " + frappe.generate_hash(length=10),
				"type": "Open",
				"probability": 10,
			}
		).insert()
		self.status = status.name
		self.pipeline = self.make_pipeline()
		self.seller = "scope-reads-" + frappe.generate_hash(length=8) + "@example.invalid"
		frappe.get_doc(
			{
				"doctype": "User",
				"email": self.seller,
				"first_name": "Scope reads seller",
				"send_welcome_email": 0,
				"roles": [{"role": "Sales User"}],
			}
		).insert(ignore_permissions=True)

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		super().tearDown()

	def make_pipeline(self):
		return frappe.get_doc(
			{
				"doctype": "CRM Pipeline",
				"pipeline_name": "Scope reads " + frappe.generate_hash(length=8),
				"probability_policy": "Stage",
				"stages": [{"status": self.status, "probability": 30}],
			}
		).insert()

	def test_same_answer_and_one_read_for_a_whole_list(self):
		expected = allowed_one_read_at_a_time(self.seller)
		self.assertIn(self.pipeline.name, expected)
		with reads("CRM Pipeline", "CRM Pipeline Role") as seen:
			condition = configuration.record_query("CRM Deal", self.seller)
			for _ in range(50):
				self.assertEqual(configuration.allowed_pipeline_names(self.seller), expected)
				self.assertEqual(configuration.record_query("CRM Deal", self.seller), condition)
				self.assertTrue(configuration.can_access_pipeline(self.pipeline.name, self.seller))
		# one pipeline read and one role read for 150 permission checks (F18: one per check)
		self.assertEqual(len(seen), 2)
		self.assertEqual(
			configuration.allowed_pipeline_names("Administrator"),
			[row.name for row in frappe.get_all("CRM Pipeline", fields=["name"])],
		)

	def test_a_role_restriction_saved_in_the_same_transaction_is_seen(self):
		self.assertTrue(configuration.can_access_pipeline(self.pipeline.name, self.seller))
		self.pipeline.append("roles", {"role": "System Manager"})
		self.pipeline.save()
		self.assertFalse(configuration.can_access_pipeline(self.pipeline.name, self.seller))
		self.assertEqual(
			configuration.allowed_pipeline_names(self.seller), allowed_one_read_at_a_time(self.seller)
		)

	def test_a_new_pipeline_is_seen_and_a_rollback_forgets(self):
		before = configuration.allowed_pipeline_names("Administrator")
		other = self.make_pipeline()
		self.assertIn(other.name, configuration.allowed_pipeline_names("Administrator"))
		self.assertEqual(len(configuration.allowed_pipeline_names("Administrator")), len(before) + 1)
		frappe.db.rollback()
		with reads("CRM Pipeline") as seen:
			self.assertNotIn(other.name, configuration.allowed_pipeline_names("Administrator"))
		self.assertEqual(len(seen), 1)


class TestDoctypeExists(IntegrationTestCase):
	def test_same_answer_and_one_read_per_transaction(self):
		# Every DocType name is read in one query on the first ask.
		names = ("CRM Deal", "CRM Pipeline", "No Such DocType F19")
		expected = {name: bool(frappe.db.exists("DocType", name)) for name in names}
		self.assertEqual(expected, {"CRM Deal": True, "CRM Pipeline": True, "No Such DocType F19": False})
		frappe.db.rollback()
		with reads("DocType") as seen:
			for _ in range(10):
				self.assertEqual({name: doctype_exists(name) for name in names}, expected)
		self.assertEqual(len(seen), 1)
		frappe.db.rollback()
		with reads("DocType") as seen:
			self.assertTrue(doctype_exists("CRM Deal"))
		self.assertEqual(len(seen), 1)


class TestDoctypeInstallRemove(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		frappe.db.rollback()
		self.name = "F19 Exists Probe " + frappe.generate_hash(length=8)

	def tearDown(self):
		frappe.db.rollback()
		if frappe.db.exists("DocType", self.name):
			frappe.delete_doc("DocType", self.name, ignore_permissions=True, force=True)
			frappe.db.commit()  # nosemgrep: frappe-manual-commit -- only after the probe leaked a commit
		super().tearDown()

	def test_an_install_is_seen_in_the_same_transaction(self):
		self.assertFalse(doctype_exists(self.name))
		with reads("DocType") as seen:
			self.assertFalse(doctype_exists(self.name))
		self.assertEqual(seen, [], "the absent answer is cached")
		install_probe(self.name)
		self.assertTrue(doctype_exists(self.name))
		frappe.db.rollback()
		self.assertFalse(frappe.db.exists("DocType", self.name), "the install did not commit")
		self.assertFalse(doctype_exists(self.name))

	def test_a_removal_is_seen_in_the_same_transaction(self):
		install_probe(self.name)
		self.assertTrue(doctype_exists(self.name))
		with reads("DocType") as seen:
			self.assertTrue(doctype_exists(self.name))
		self.assertEqual(seen, [], "the installed answer is cached")
		frappe.delete_doc("DocType", self.name, ignore_permissions=True)
		self.assertFalse(doctype_exists(self.name))
		frappe.db.rollback()
		self.assertFalse(frappe.db.exists("DocType", self.name), "the removal did not commit")


class TestShopSalesPipeline(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")

	def tearDown(self):
		frappe.set_user("Administrator")
		super().tearDown()

	def test_ensure_is_idempotent_and_builds_the_d1_stages(self):
		first = shop_sales.ensure()
		second = shop_sales.ensure()
		self.assertEqual(first["pipeline"], shop_sales.SHOP_SALES_PIPELINE)
		self.assertFalse(second["created"])
		self.assertEqual(second["stages"], [name for name, *_ in shop_sales.STAGES])
		types = {
			row.name: row.type
			for row in frappe.get_all(
				"CRM Deal Status", filters={"name": ["in", second["stages"]]}, fields=["name", "type"]
			)
		}
		self.assertEqual(types["Ganado"], "Won")
		self.assertEqual(types["Perdido"], "Lost")
		self.assertEqual(types["Nuevo"], "Open")
		self.assertTrue(frappe.db.exists("CRM Lost Reason", shop_sales.QUOTE_DECLINED_REASON))
		pipeline = frappe.get_doc("CRM Pipeline", shop_sales.SHOP_SALES_PIPELINE)
		self.assertEqual(pipeline.probability_policy, "Stage")
		lost = next(row for row in pipeline.stages if row.status == "Perdido")
		self.assertEqual(lost.outcome, "Lost")
		self.assertIn("lost_reason", lost.required_fields)
		self.assertEqual(shop_sales.outcome_stage(pipeline.name, "Won"), "Ganado")
		self.assertEqual(shop_sales.outcome_stage(pipeline.name, "Lost"), "Perdido")
		self.assertIsNone(shop_sales.outcome_stage(pipeline.name, "Open"))
		self.assertTrue(shop_sales.is_sales_pipeline(pipeline.name))
		self.assertFalse(shop_sales.is_sales_pipeline("legacy-sales"))

	def test_default_pipeline_opens_new_deals_on_nuevo_and_lost_needs_its_reason(self):
		result = shop_sales.ensure(make_default=True)
		self.assertTrue(result["is_default"])
		self.assertEqual(default_pipeline(), shop_sales.SHOP_SALES_PIPELINE)
		deal = frappe.get_doc(
			{
				"doctype": "CRM Deal",
				"deal_owner": "Administrator",
				"expected_deal_value": 1200,
				"expected_closure_date": "2040-02-10",
			}
		).insert()
		self.assertEqual((deal.pipeline, deal.status), (shop_sales.SHOP_SALES_PIPELINE, "Nuevo"))
		self.assertEqual(deal.probability, 10)  # Stage policy.
		deal.status = "Cotizado"
		deal.save()
		self.assertEqual(deal.probability, 50)
		# A repair stage is not a sales stage.
		deal.status = frappe.db.get_value(
			"CRM Deal Status", {"name": ["not in", [s for s, *_ in shop_sales.STAGES]]}
		)
		if deal.status:
			with self.assertRaises(frappe.ValidationError):
				deal.save()
			deal.reload()
		deal.status = "Perdido"
		with self.assertRaises(frappe.ValidationError):
			deal.save()
		deal.reload()
		deal.status = "Perdido"
		deal.lost_reason = shop_sales.QUOTE_DECLINED_REASON
		deal.save()
		self.assertTrue(deal.closed_date)
		self.assertEqual(deal.probability, 0)

	def test_adopting_refuses_a_same_named_stage_with_another_outcome(self):
		# Tests in a class share one transaction: undo this conflict before the next one.
		frappe.db.savepoint("shop_sales_conflict")
		try:
			if frappe.db.exists("CRM Deal Status", "Ganado"):
				frappe.db.set_value("CRM Deal Status", "Ganado", "type", "Open")
			else:
				frappe.get_doc(
					{"doctype": "CRM Deal Status", "deal_status": "Ganado", "type": "Open"}
				).insert()
			with self.assertRaises(frappe.ValidationError):
				shop_sales.ensure()
		finally:
			frappe.db.rollback(save_point="shop_sales_conflict")

	def test_shop_sales_api_enforces_owner_permission_and_applies_in_batches_with_receipt(self):
		from crm.pipeline import api as pipeline_api
		from crm.pipeline.services import stage_backfill

		seller = "shop-sales-" + frappe.generate_hash(length=8) + "@example.invalid"
		frappe.get_doc(
			{
				"doctype": "User",
				"email": seller,
				"first_name": "Seller",
				"send_welcome_email": 0,
				"roles": [{"role": "Sales User"}],
			}
		).insert(ignore_permissions=True)
		try:
			frappe.set_user(seller)
			for fn in (
				pipeline_api.get_shop_sales_status,
				pipeline_api.adopt_shop_sales_pipeline,
				pipeline_api.preview_shop_sales_backfill,
				pipeline_api.apply_shop_sales_backfill,
			):
				with self.assertRaises(frappe.PermissionError):
					fn()
			frappe.set_user("Administrator")
			adopted = pipeline_api.adopt_shop_sales_pipeline(make_default=1)
			self.assertTrue(adopted["is_default"])
			state = pipeline_api.get_shop_sales_status()
			self.assertTrue(state["exists"])
			self.assertTrue(state["is_default"])
			with self.assertRaises(frappe.ValidationError):
				pipeline_api.apply_shop_sales_backfill(batch_size=0)
			if frappe.db.exists("CRM Pipeline", LEGACY_PIPELINE):
				for stage_name in ("New Lead", "Approved"):
					if not frappe.db.exists("CRM Deal Status", stage_name):
						frappe.get_doc(
							{"doctype": "CRM Deal Status", "deal_status": stage_name, "type": "Open"}
						).insert()
				created = []
				for idx in range(3):
					deal = frappe.get_doc(
						{
							"doctype": "CRM Deal",
							"pipeline": LEGACY_PIPELINE,
							"status": "New Lead",
							"deal_name": f"Batch deal {idx}",
							"deal_owner": "Administrator",
							"expected_deal_value": 100,
							"expected_closure_date": "2040-02-10",
						}
					).insert()
					created.append(deal.name)
				preview_res = pipeline_api.preview_shop_sales_backfill(samples=2)
				self.assertGreaterEqual(preview_res["deals"], 3)
				self.assertTrue(preview_res["pipeline_exists"])
				first = stage_backfill.apply(names=created, limit=2, commit=False)
				self.assertEqual(first["moved"], 2)
				self.assertEqual(first["remaining"], 1)
				self.assertFalse(first["done"])
				self.assertEqual(first["to_stage"]["Nuevo"], 2)
				second = stage_backfill.apply(names=created, limit=2, commit=False)
				self.assertEqual(second["moved"], 1)
				self.assertEqual(second["remaining"], 0)
				self.assertTrue(second["done"])
				third = stage_backfill.apply(names=created, limit=2, commit=False)
				self.assertEqual(third["moved"], 0)
				self.assertTrue(third["done"])
		finally:
			frappe.set_user("Administrator")
			frappe.db.rollback()


CLOCK = datetime.time(16, 30)

SETTINGS = {
	"companies": False,
	"inquiries": True,
	"phone_required": True,
	"first_follow_up": "none",
	"ask_salutation": False,
	"ask_gender": False,
	"retry_after": "tomorrow",
	"follow_up_message": "",
}


def today_at(clock=CLOCK, days=0):
	return datetime.datetime.combine(getdate(add_days(nowdate(), days)), clock)


class OutcomeCase(DealsListTestCase):
	def setUp(self):
		super().setUp()
		self.leads: list[str] = []
		self.reasons: list[str] = []
		self.settings = patch.object(prospect_settings, "get", return_value=dict(SETTINGS))
		self.settings.start()

	def tearDown(self):
		self.settings.stop()
		frappe.set_user("Administrator")
		for doctype, names in (("CRM Deal", self.deals), ("CRM Lead", self.leads)):
			for name in names:
				frappe.db.delete("CRM Task", {"reference_doctype": doctype, "reference_docname": name})
				frappe.db.delete("Comment", {"reference_doctype": doctype, "reference_name": name})
		for name in self.leads:
			frappe.delete_doc("CRM Lead", name, force=True, ignore_missing=True)
		super().tearDown()
		for name in self.reasons:
			frappe.delete_doc("CRM Lost Reason", name, force=True, ignore_missing=True)

	def make_lead(self) -> str:
		lead = frappe.get_doc({"doctype": "CRM Lead", "first_name": "Ana", "last_name": "Pruebas"})
		lead.flags.ignore_permissions = True
		lead.insert()
		self.leads.append(lead.name)
		return lead.name

	def make_task(self, doctype, name, **values) -> str:
		task = frappe.get_doc(
			{
				"doctype": "CRM Task",
				"title": "Dar seguimiento",
				"status": "Todo",
				"activity_type": "WhatsApp",
				"due_date": today_at(days=-1),
				"assigned_to": "Administrator",
				"reference_doctype": doctype,
				"reference_docname": name,
				**values,
			}
		)
		task.insert(ignore_permissions=True)
		return str(task.name)

	def lost_reason(self) -> str:
		name = "ZZ Outcome price"
		if not frappe.db.exists("CRM Lost Reason", name):
			frappe.get_doc({"doctype": "CRM Lost Reason", "lost_reason": name}).insert(
				ignore_permissions=True
			)
			self.reasons.append(name)
		return name

	def comments(self, doctype, name):
		return frappe.get_all(
			"Comment",
			filters={"reference_doctype": doctype, "reference_name": name, "comment_type": "Comment"},
			pluck="content",
		)


class TestOutcomeOptions(OutcomeCase):
	def test_a_deal_follow_up_offers_the_four_outcomes_and_a_written_message(self):
		deal = self.make_deal()
		frappe.db.set_value("CRM Deal", deal, {"first_name": "Rosa", "mobile_no": "+52 669 123 4567"})
		self.lost_reason()
		state = api.options(self.make_task("CRM Deal", deal))
		self.assertEqual([row["key"] for row in state["actions"]], ["answered", "no_answer", "won", "lost"])
		self.assertTrue(state["open"])
		self.assertTrue(state["can_change"])
		self.assertEqual(state["attempts"], 0)
		self.assertIn("Rosa", state["reach"]["message"])
		self.assertEqual(state["reach"]["call"], "tel:+526691234567")
		self.assertEqual([row["key"] for row in state["whens"]], list(outcomes.WHENS))
		self.assertTrue(state["reasons"])

	def test_a_prospect_offers_no_purchase_and_asks_why_it_is_lost(self):
		lead = self.make_lead()
		self.lost_reason()
		state = api.options(self.make_task("CRM Lead", lead))
		keys = [row["key"] for row in state["actions"]]
		self.assertNotIn("won", keys)
		lost = next(row for row in state["actions"] if row["key"] == "lost")
		self.assertEqual(lost["ask"], "reason")
		self.assertTrue(state["reasons"])

	def test_a_task_on_anything_else_is_refused(self):
		task = frappe.get_doc(
			{"doctype": "CRM Task", "title": "Suelta", "status": "Todo", "assigned_to": "Administrator"}
		).insert(ignore_permissions=True)
		try:
			with self.assertRaises(frappe.ValidationError):
				api.options(str(task.name))
		finally:
			frappe.delete_doc("CRM Task", task.name, force=True)

	def test_a_phone_in_the_name_field_is_not_said_as_a_name(self):
		deal = self.make_deal()
		frappe.db.set_value("CRM Deal", deal, "first_name", "6951199223")
		record = frappe.get_doc("CRM Deal", deal)
		with patch("crm.forms.settings.business_name", return_value="Doco"):
			text = outcomes.fill("Hola {nombre}, soy {vendedor} de {negocio}.", record, {"seller": "Karla"})
		self.assertEqual(text, "Hola, soy Karla de Doco.")

	def test_the_shop_message_fills_english_and_spanish_words(self):
		deal = self.make_deal()
		frappe.db.set_value("CRM Deal", deal, "first_name", "Rosa")
		record = frappe.get_doc("CRM Deal", deal)
		with patch("crm.forms.settings.business_name", return_value="Doco"):
			text = outcomes.fill("Hola {nombre}, de {negocio}; {name} {business}", record)
		self.assertEqual(text, "Hola Rosa, de Doco; Rosa Doco")


class TestOutcomeRecord(OutcomeCase):
	def test_no_answer_counts_the_try_and_brings_it_back_at_its_hour(self):
		deal = self.make_deal()
		task = self.make_task("CRM Deal", deal)
		modified = str(frappe.db.get_value("CRM Task", task, "modified"))
		answer = api.record(task, "no_answer", modified=modified)
		row = frappe.db.get_value("CRM Task", task, ["status", "due_date", "no_answer_count"], as_dict=True)
		self.assertEqual(row.status, "Todo")
		self.assertEqual(row.no_answer_count, 1)
		self.assertEqual(get_datetime(row.due_date), today_at(days=1))
		self.assertIn("1", " ".join(self.comments("CRM Deal", deal)))
		self.assertTrue(answer["message"])

	def test_the_shop_can_bring_it_back_in_two_hours(self):
		deal = self.make_deal()
		task = self.make_task("CRM Deal", deal)
		self.settings.stop()
		with patch.object(prospect_settings, "get", return_value={**SETTINGS, "retry_after": "2h"}):
			api.record(task, "no_answer")
		self.settings.start()
		due = get_datetime(frappe.db.get_value("CRM Task", task, "due_date"))
		self.assertLess(abs((due - add_to_date(now_datetime(), hours=2)).total_seconds()), 120)

	def test_answered_closes_it_and_schedules_the_next_at_the_same_hour(self):
		deal = self.make_deal()
		task = self.make_task("CRM Deal", deal)
		answer = api.record(task, "answered", when="3d")
		self.assertEqual(frappe.db.get_value("CRM Task", task, "status"), "Done")
		following = frappe.get_all(
			"CRM Task",
			filters={"reference_docname": deal, "status": "Todo"},
			fields=["title", "activity_type", "due_date", "assigned_to"],
		)
		self.assertEqual(len(following), 1)
		self.assertEqual(following[0].title, "Dar seguimiento")
		self.assertEqual(following[0].activity_type, "WhatsApp")
		self.assertEqual(get_datetime(following[0].due_date), today_at(days=3))
		self.assertTrue(answer["next"])

	def test_answered_with_nothing_else_only_closes_it(self):
		deal = self.make_deal()
		task = self.make_task("CRM Deal", deal)
		api.record(task, "answered", when="none")
		self.assertFalse(frappe.get_all("CRM Task", filters={"reference_docname": deal, "status": "Todo"}))
		with self.assertRaises(frappe.ValidationError):
			api.record(self.make_task("CRM Deal", deal), "answered", when="someday")

	def test_bought_wins_the_deal_and_cancels_its_other_follow_ups(self):
		deal = self.make_deal()
		task = self.make_task("CRM Deal", deal)
		other = self.make_task("CRM Deal", deal, title="Mandar cotización")
		api.record(task, "won")
		status = frappe.db.get_value("CRM Deal", deal, "status")
		self.assertEqual(frappe.db.get_value("CRM Deal Status", status, "type"), "Won")
		self.assertEqual(frappe.db.get_value("CRM Task", task, "status"), "Done")
		self.assertEqual(frappe.db.get_value("CRM Task", other, "status"), "Canceled")

	def test_does_not_want_it_loses_the_deal_with_the_reason_tapped(self):
		deal = self.make_deal()
		self.lost_reason()
		task = self.make_task("CRM Deal", deal)
		reason = api.options(task)["reasons"][0]["value"]
		with self.assertRaises(frappe.ValidationError):
			api.record(task, "lost", reason="Inventado")
		api.record(task, "lost", reason=reason)
		row = frappe.db.get_value("CRM Deal", deal, ["status", "lost_reason"], as_dict=True)
		self.assertEqual(frappe.db.get_value("CRM Deal Status", row.status, "type"), "Lost")
		self.assertEqual(row.lost_reason, reason)

	def test_a_prospect_that_does_not_want_it_moves_to_a_lost_status(self):
		lead = self.make_lead()
		self.lost_reason()
		task = self.make_task("CRM Lead", lead)
		reason = api.options(task)["reasons"][0]["value"]
		api.record(task, "lost", reason=reason)
		row = frappe.db.get_value("CRM Lead", lead, ["status", "lost_reason"], as_dict=True)
		self.assertEqual(frappe.db.get_value("CRM Lead Status", row.status, "type"), "Lost")
		self.assertEqual(row.lost_reason, reason)

	def test_a_stale_or_closed_task_is_refused(self):
		deal = self.make_deal()
		task = self.make_task("CRM Deal", deal)
		with self.assertRaises(frappe.TimestampMismatchError):
			api.record(task, "no_answer", modified="2020-01-01 00:00:00")
		api.record(task, "answered", when="none")
		with self.assertRaises(frappe.ValidationError):
			api.record(task, "no_answer")

	def test_a_provider_owns_its_tasks_and_hands_shared_outcomes_back(self):
		deal = self.make_deal()
		task = self.make_task("CRM Deal", deal)
		applied = []

		def offer(task, record):
			return {
				"actions": [{"key": "notified", "label": "Ya le avisé"}, outcomes.own_action("no_answer")],
				"message": "Tu equipo está listo",
				"detail": "iPhone · RO-1",
			}

		def apply(task, record, action, values):
			applied.append(action)
			if action == "notified":
				outcomes.close(task)
				return {"message": "Aviso registrado"}
			return None

		provider = SimpleNamespace(offer=offer, apply=apply)
		with patch.object(outcomes, "_providers", return_value=[provider]):
			state = api.options(task)
			self.assertEqual([row["key"] for row in state["actions"]], ["notified", "no_answer"])
			self.assertEqual(state["detail"], "iPhone · RO-1")
			self.assertEqual(state["reach"]["message"], "Tu equipo está listo")
			api.record(task, "no_answer")
			self.assertEqual(frappe.db.get_value("CRM Task", task, "no_answer_count"), 1)
			answer = api.record(task, "notified")
			with self.assertRaises(frappe.ValidationError):
				api.record(self.make_task("CRM Deal", deal), "won")
		self.assertEqual(applied, ["no_answer", "notified"])
		self.assertEqual(answer["message"], "Aviso registrado")
		self.assertEqual(frappe.db.get_value("CRM Task", task, "status"), "Done")


class TestOutcomeSettings(OutcomeCase):
	def test_retry_and_message_are_validated_choices(self):
		self.settings.stop()
		try:
			with patch.object(prospect_settings, "_stored", return_value={"retry_after": "nunca"}):
				self.assertEqual(prospect_settings.get()["retry_after"], "tomorrow")
				self.assertEqual(prospect_settings.get()["follow_up_message"], "")
			with (
				patch("frappe.db.set_single_value"),
				patch.object(prospect_settings, "_stored", return_value={}),
			):
				saved = prospect_settings.save(
					{"retry_after": "2d", "follow_up_message": "  Hola {nombre}  "}
				)
				self.assertEqual(saved["retry_after"], "2d")
				self.assertEqual(saved["follow_up_message"], "Hola {nombre}")
				with self.assertRaises(frappe.ValidationError):
					prospect_settings.save({"retry_after": "nunca"})
				with self.assertRaises(frappe.ValidationError):
					prospect_settings.save({"follow_up_message": "x" * 501})
		finally:
			self.settings.start()
