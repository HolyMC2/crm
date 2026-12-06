"""Backend of the deals list unification (docs/DEALS_LIST_UNIFICATION.md §1-§5).

A deal's next step: schedule, snooze, reschedule, complete (crm.api.next_step).

Next-step reminders reach the assignee; overdue ones reach their manager, once.

Ctrl+K deal provider (CRM-S3.3): a customer's name, phone or RO finds their deal.

Agenda attendee picker: coworkers stay searchable when the worker cannot read Contacts.
"""

import csv
import datetime
import io
import json
import types
from unittest import TestCase, skipIf
from unittest.mock import patch
from uuid import uuid4

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import add_days, add_to_date, fmt_money, get_datetime, getdate, now_datetime, nowdate, today

from crm.api import deal_queues, list_columns, list_columns_crm, palette
from crm.api import next_step as api
from crm.api.doc import get_data
from crm.api.list_export import build_export, export_list
from crm.api.list_tokens import open_deal_statuses, resolve_filter_tokens
from crm.patches.v1_0 import unpack_deal_list_views
from crm.pipeline.api import get_visible_stages
from crm.pipeline.constants import NEXT_ACTIVITY_FIELDS
from crm.pipeline.services import next_step, reminders
from crm.pipeline.services.next_activity import backfill
from crm.tests import virtual_column_fixtures

try:
	from crm.api.agenda import search_people

	HAS_FRAPPE = True
except ImportError:  # bench-free run
	HAS_FRAPPE = False
	IntegrationTestCase = TestCase


HIDDEN_STAGE = "ZZ Test Hidden Stage"

VISIBLE_STAGE = "ZZ Test Visible Stage"


def open_deal_status() -> str:
	name = frappe.db.get_value(
		"CRM Deal Status", {"type": "Open", "hidden": 0}, "name"
	) or frappe.db.get_value("CRM Deal Status", {"type": "Ongoing", "hidden": 0}, "name")
	assert name, "site has no non-terminal CRM Deal Status"
	return name


class NextActivityTestCase(IntegrationTestCase):
	"""Fixtures are owned by the test: tasks are removed before deals, or the
	dynamic link from CRM Task would block the deal delete."""

	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		self.deals: list[str] = []
		self.tasks: list[str] = []

	def tearDown(self):
		for name in self.tasks:
			frappe.delete_doc("CRM Task", name, force=True, ignore_missing=True)
		for name in self.deals:
			frappe.delete_doc("CRM Deal", name, force=True, ignore_missing=True)
		super().tearDown()

	# -- fixtures ---------------------------------------------------------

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

	def make_task(self, deal: str, title: str, days: int | None, activity_type: str = "Task") -> str:
		task = frappe.get_doc(
			{
				"doctype": "CRM Task",
				"title": title,
				"status": "Todo",
				"activity_type": activity_type,
				"due_date": add_to_date(get_datetime(), days=days) if days is not None else None,
				"reference_doctype": "CRM Deal",
				"reference_docname": deal,
			}
		)
		task.flags.ignore_permissions = True
		task.insert()
		self.tasks.append(task.name)
		return task.name

	def stored(self, deal: str) -> dict:
		return frappe.db.get_value("CRM Deal", deal, NEXT_ACTIVITY_FIELDS, as_dict=True)

	# -- next activity ----------------------------------------------------

	def test_open_task_lands_on_its_deal(self):
		deal = self.make_deal()
		task = self.make_task(deal, "Llamar al cliente", days=1, activity_type="Call")

		stored = self.stored(deal)
		self.assertEqual(stored.next_activity_task, str(task))
		self.assertEqual(stored.next_activity_title, "Llamar al cliente")
		self.assertEqual(stored.next_activity_type, "Call")
		self.assertEqual(
			get_datetime(stored.next_activity_at),
			get_datetime(frappe.db.get_value("CRM Task", task, "due_date")),
		)

	def test_earlier_task_wins_and_done_falls_back_to_the_next_one(self):
		deal = self.make_deal()
		later = self.make_task(deal, "Cotizar", days=5)
		sooner = self.make_task(deal, "Confirmar refaccion", days=1)

		self.assertEqual(self.stored(deal).next_activity_task, str(sooner))

		task = frappe.get_doc("CRM Task", sooner)
		task.status = "Done"
		task.save()

		self.assertEqual(self.stored(deal).next_activity_task, str(later))

	def test_undated_task_ranks_after_a_dated_one(self):
		deal = self.make_deal()
		undated = self.make_task(deal, "Sin fecha", days=None)

		self.assertEqual(self.stored(deal).next_activity_task, str(undated))

		dated = self.make_task(deal, "Con fecha", days=9)
		self.assertEqual(self.stored(deal).next_activity_task, str(dated))

	def test_deleting_the_last_open_task_clears_the_fields(self):
		deal = self.make_deal()
		task = self.make_task(deal, "Unica tarea", days=2)
		self.assertIsNotNone(self.stored(deal).next_activity_at)

		# on_trash runs before Frappe's link check: the hook must have cleared the
		# Link field by then, or the delete is refused.
		frappe.delete_doc("CRM Task", task)
		self.tasks.remove(task)

		self.assertEqual(dict(self.stored(deal)), dict.fromkeys(NEXT_ACTIVITY_FIELDS, None))

	def test_moving_a_task_refreshes_both_deals(self):
		source = self.make_deal()
		target = self.make_deal()
		task = self.make_task(source, "Entregar equipo", days=3)

		doc = frappe.get_doc("CRM Task", task)
		doc.reference_docname = target
		doc.save()

		self.assertIsNone(self.stored(source).next_activity_at)
		self.assertEqual(self.stored(target).next_activity_task, str(task))

	def test_backfill_restores_values_blanked_by_sql(self):
		deal = self.make_deal()
		task = self.make_task(deal, "Recordar pago", days=4)
		frappe.db.set_value(
			"CRM Deal", deal, dict.fromkeys(NEXT_ACTIVITY_FIELDS, None), update_modified=False
		)
		self.assertIsNone(self.stored(deal).next_activity_at)

		counts = backfill()

		self.assertEqual(self.stored(deal).next_activity_task, str(task))
		self.assertGreaterEqual(counts["CRM Deal"], 1)
		self.assertIn("CRM Lead", counts)


class VisibleStagesTestCase(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		for stage, hidden in ((HIDDEN_STAGE, 1), (VISIBLE_STAGE, 0)):
			frappe.get_doc(
				{
					"doctype": "CRM Deal Status",
					"deal_status": stage,
					"type": "Open",
					"position": 99,
					"probability": 40,
					"hidden": hidden,
				}
			).insert(ignore_permissions=True, ignore_if_duplicate=True)

	def tearDown(self):
		for stage in (HIDDEN_STAGE, VISIBLE_STAGE):
			frappe.delete_doc("CRM Deal Status", stage, force=True, ignore_missing=True)
		super().tearDown()

	def test_hidden_deal_stages_are_not_offered(self):
		names = [stage["name"] for stage in get_visible_stages("CRM Deal")]
		self.assertIn(VISIBLE_STAGE, names)
		self.assertNotIn(HIDDEN_STAGE, names)

	def test_stages_come_back_in_position_order(self):
		positions = [stage["position"] for stage in get_visible_stages("CRM Deal Status")]
		self.assertEqual(positions, sorted(positions))

	def test_lead_stages_default_the_columns_they_do_not_have(self):
		stages = get_visible_stages("CRM Lead")
		self.assertTrue(stages, "site has no CRM Lead Status")
		self.assertTrue(all(stage["hidden"] == 0 and stage["probability"] is None for stage in stages))

	def test_an_unknown_doctype_is_rejected(self):
		with self.assertRaises(frappe.ValidationError):
			get_visible_stages("Contact")


FIXTURE = "crm.tests.virtual_column_fixtures"

BROKEN = "crm.tests.virtual_column_fixtures_broken"

MISSING = "crm.tests.virtual_column_fixtures_not_there"

CRM = "crm.api.list_columns_crm"


def site_clock(utc: str):
	"""Pin frappe's clock to a UTC instant; system time zone conversion still applies.

	freezegun is not part of the bench image, so frappe.utils.data gets a datetime
	module whose ``datetime.now(tz)`` answers for that instant.
	"""
	instant = datetime.datetime.fromisoformat(utc).replace(tzinfo=datetime.UTC)

	class Clock(datetime.datetime):
		@classmethod
		def now(cls, tz=None):
			return instant.astimezone(tz) if tz else instant.replace(tzinfo=None)

	module = types.SimpleNamespace(
		**{k: getattr(datetime, k) for k in dir(datetime) if not k.startswith("__")}
	)
	module.datetime = Clock
	return patch("frappe.utils.data.datetime", module)


def hooks(*paths):
	return patch.object(list_columns, "hook_paths", return_value=list(paths))


def terminal_status(kind="Won"):
	name = frappe.db.get_value("CRM Deal Status", {"type": kind}, "name")
	assert name, f"site has no {kind} CRM Deal Status"
	return name


class DealsListTestCase(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		self.deals: list[str] = []
		self.views: list = []
		self.users: list[str] = []
		virtual_column_fixtures.CALLS.clear()

	def tearDown(self):
		frappe.set_user("Administrator")
		for name in self.views:
			frappe.db.delete("CRM View Settings", {"name": name})
		for name in self.deals:
			frappe.delete_doc("CRM Deal", name, force=True, ignore_missing=True)
		for name in self.users:
			frappe.delete_doc("User", name, force=True, ignore_missing=True)
		super().tearDown()

	def make_deal(self, status=None, **values) -> str:
		deal = frappe.get_doc(
			{
				"doctype": "CRM Deal",
				"status": status or open_deal_status(),
				"deal_owner": "Administrator",
				"expected_deal_value": 100,
				"expected_closure_date": add_to_date(nowdate(), days=30),
			}
		)
		deal.flags.ignore_permissions = True
		deal.insert()
		self.deals.append(deal.name)
		if values:
			# next_activity_* are derived by crm/pipeline hooks; a direct write models
			# the stored state without creating tasks.
			frappe.db.set_value("CRM Deal", deal.name, values, update_modified=False)
		return deal.name

	def make_user(self, role: str | None) -> str:
		email = f"zz-dealslist-{frappe.generate_hash(length=8)}@example.invalid"
		user = frappe.get_doc(
			{
				"doctype": "User",
				"email": email,
				"first_name": "ZZ Deals List",
				"send_welcome_email": 0,
				"roles": [{"role": role}] if role else [],
			}
		)
		user.flags.no_welcome_mail = True
		user.insert(ignore_permissions=True)
		self.users.append(email)
		return email

	def list_names(self, filters, **kwargs):
		filters = {**filters, "name": ["in", self.deals]}
		result = get_data(
			"CRM Deal", filters, kwargs.pop("order_by", "creation asc"), page_length=100, **kwargs
		)
		return result


class TestFilterTokens(DealsListTestCase):
	def test_dict_and_list_forms_resolve_without_mutating_the_input(self):
		frappe.set_user("Administrator")
		base = today()
		stored = {
			"next_activity_at": ["<", "@today"],
			"expected_closure_date": ["between", ["@today-1", "@today+7"]],
			"modified": "@today",
			"deal_owner": "@me",
			"_assign": ["like", "%@me%"],
			"status": ["in", "@open_deal_statuses"],
			"source": ["in", ["@open_deal_statuses", "Literal"]],
			"deal_name": "not-a-token",
		}
		snapshot = json.dumps(stored, sort_keys=True)
		resolved = resolve_filter_tokens(stored)
		self.assertEqual(json.dumps(stored, sort_keys=True), snapshot, "saved view must keep its tokens")
		self.assertEqual(resolved["next_activity_at"], ["<", base])
		self.assertEqual(
			resolved["expected_closure_date"], ["between", [add_days(base, -1), add_days(base, 7)]]
		)
		self.assertEqual(resolved["modified"], base)
		self.assertEqual(resolved["deal_owner"], "Administrator")
		self.assertEqual(resolved["_assign"], ["like", "%Administrator%"])
		self.assertEqual(resolved["status"], ["in", open_deal_statuses()])
		self.assertEqual(resolved["source"], ["in", [*open_deal_statuses(), "Literal"]])
		self.assertEqual(resolved["deal_name"], "not-a-token")

		as_list = resolve_filter_tokens(
			[
				["CRM Deal", "next_activity_at", ">=", "@today+2"],
				["status", "not in", "@open_deal_statuses"],
				["deal_owner", "=", "@me"],
			]
		)
		self.assertEqual(as_list[0], ["CRM Deal", "next_activity_at", ">=", add_days(base, 2)])
		self.assertEqual(as_list[1], ["status", "not in", open_deal_statuses()])
		self.assertEqual(as_list[2], ["deal_owner", "=", "Administrator"])
		self.assertEqual(resolve_filter_tokens(json.dumps({"a": "@today"})), {"a": base})
		self.assertIsNone(resolve_filter_tokens(None))

	def test_today_is_the_site_date_across_the_utc_midnight(self):
		# 23:30 UTC is still the 28th in Mexico City and already the 29th in Tokyo.
		with site_clock("2026-09-28 23:30:00"):
			with patch("frappe.utils.data.get_system_timezone", return_value="America/Mexico_City"):
				self.assertEqual(resolve_filter_tokens({"d": "@today"}), {"d": "2026-09-28"})
				self.assertEqual(resolve_filter_tokens({"d": "@today+1"}), {"d": "2026-09-29"})
			with patch("frappe.utils.data.get_system_timezone", return_value="Asia/Tokyo"):
				self.assertEqual(resolve_filter_tokens({"d": "@today"}), {"d": "2026-09-29"})
				self.assertEqual(resolve_filter_tokens({"d": "@today-1"}), {"d": "2026-09-28"})

	def test_overdue_excludes_undated_and_today(self):
		start = get_datetime(f"{today()} 00:00:00")
		before = self.make_deal(next_activity_task="ZZ-T", next_activity_at=add_to_date(start, seconds=-1))
		at_midnight = self.make_deal(next_activity_task="ZZ-T", next_activity_at=start)
		undated = self.make_deal(next_activity_task="ZZ-T")
		names = {row["name"] for row in self.list_names({"next_activity_at": deal_queues.OVERDUE})["data"]}
		self.assertEqual(names & {before, at_midnight, undated}, {before})

	def test_open_statuses_come_from_the_status_type(self):
		statuses = open_deal_statuses()
		self.assertNotIn(terminal_status("Won"), statuses)
		self.assertNotIn(terminal_status("Lost"), statuses)
		self.assertIn(open_deal_status(), statuses)

	def test_get_data_and_totals_apply_the_tokens(self):
		overdue = self.make_deal(
			next_activity_task="ZZ-TASK", next_activity_at=add_to_date(get_datetime(), days=-2)
		)
		later = self.make_deal(
			next_activity_task="ZZ-TASK", next_activity_at=add_to_date(get_datetime(), days=3)
		)
		result = self.list_names({"next_activity_at": ["<", "@today"]})
		names = [row["name"] for row in result["data"]]
		self.assertIn(overdue, names)
		self.assertNotIn(later, names)
		self.assertEqual(result["total_count"], 1)

		from crm.api.doc import aggregate_deal_metrics

		metrics = aggregate_deal_metrics(
			filters=json.dumps({"next_activity_at": ["<", "@today"], "name": ["in", self.deals]})
		)
		self.assertEqual(sum(stage.get("count", 0) for stage in metrics["stages"]), 1)


class TestVirtualColumns(DealsListTestCase):
	def test_descriptors_are_normalised_and_failures_skipped(self):
		with hooks(FIXTURE, MISSING, BROKEN, CRM):
			columns = list_columns.get_virtual_columns("CRM Deal")
		keys = [column["key"] for column in columns]
		self.assertEqual(keys, ["_v_fixture", "_v_broken", "_v_next_step", "_v_weighted"])
		for column in columns:
			self.assertEqual((column["virtual"], column["sortable"], column["filterable"]), (1, 0, 0))
		self.assertEqual(columns[0]["groupable"], 1)
		self.assertEqual(columns[1]["groupable"], 0)

	def test_get_data_strips_virtual_keys_and_enriches_in_row_order(self):
		first, second, third = self.make_deal(), self.make_deal(), self.make_deal()
		columns = [
			{"label": "Deal Name", "type": "Data", "key": "deal_name", "width": "10rem"},
			{"label": "Fixture", "type": "Data", "key": "_v_fixture", "width": "8rem"},
			{"label": "Gone", "type": "Data", "key": "_v_uninstalled", "width": "8rem"},
		]
		with hooks(FIXTURE):
			result = self.list_names(
				{},
				order_by="_v_fixture desc",  # virtual sort falls back to the native default
				columns=json.dumps(columns),
				rows=json.dumps(["name", "deal_name", "_v_fixture", "_v_uninstalled"]),
			)
			ordered = self.list_names(
				{},
				order_by="creation desc, _v_fixture asc",
				columns=json.dumps(columns),
				rows=json.dumps(["deal_name", "_v_fixture"]),
			)
		self.assertEqual(
			[column["key"] for column in result["columns"]],
			["deal_name", "_v_fixture"],
			"a column whose provider is not installed is hidden",
		)
		self.assertEqual({row["name"] for row in result["data"]}, {first, second, third})
		for row in result["data"]:
			self.assertEqual(row["_v_fixture"], f"fx-{row['name']}")
			self.assertNotIn("_v_uninstalled", row)
		self.assertEqual([row["name"] for row in ordered["data"]], [third, second, first])
		self.assertEqual(
			[row["_v_fixture"] for row in ordered["data"]], [f"fx-{n}" for n in (third, second, first)]
		)
		self.assertEqual(virtual_column_fixtures.CALLS[-1]["keys"], {"_v_fixture"})

	def test_a_failing_provider_does_not_break_the_list(self):
		deal = self.make_deal()
		with hooks(BROKEN, FIXTURE, MISSING), patch.object(frappe, "log_error") as log_error:
			result = self.list_names({}, rows=json.dumps(["name", "_v_broken", "_v_fixture"]), columns="[]")
		row = next(row for row in result["data"] if row["name"] == deal)
		self.assertIsNone(row["_v_broken"], "a failed provider's values are cleared, never half-filled")
		self.assertEqual(row["_v_fixture"], f"fx-{deal}")
		self.assertGreaterEqual(log_error.call_count, 2)  # import failure + enrich failure

	def test_crm_provider_next_step_and_weighted(self):
		past = add_to_date(get_datetime(), days=-1)
		deal = self.make_deal(
			next_activity_task="ZZ-TASK",
			next_activity_at=past,
			next_activity_type="Call",
			next_activity_title="Llamar",
			deal_value=1000,
			probability=25,
		)
		idle = self.make_deal()
		rows = [{"name": deal}, {"name": idle}]
		with hooks(CRM):
			list_columns.enrich_rows("CRM Deal", rows, {"_v_next_step", "_v_weighted"})
		step = rows[0]["_v_next_step"]
		self.assertEqual(step["task"], "ZZ-TASK")
		self.assertEqual(step["type"], "Call")
		self.assertTrue(step["overdue"])
		self.assertEqual(step["days"], -1)
		self.assertIsNone(rows[1]["_v_next_step"])
		currency = frappe.db.get_value("CRM Deal", deal, "currency") or frappe.db.get_single_value(
			"FCRM Settings", "currency"
		)
		# Metric contract v2: the forecast weighs the expected amount (100), not the
		# recorded deal value, so the column agrees with the board and dashboard.
		self.assertEqual(rows[0]["_v_weighted"], fmt_money(25, currency=currency))
		future = list_columns_crm.next_step(
			frappe._dict(next_activity_task="T", next_activity_at=add_to_date(get_datetime(), days=2))
		)
		self.assertFalse(future["overdue"])
		self.assertEqual(future["days"], 2)

	def test_provider_does_not_leak_deals_the_user_cannot_read(self):
		deal = self.make_deal(next_activity_task="ZZ-TASK", next_activity_at=get_datetime())
		outsider = self.make_user(None)
		rows = [{"name": deal}]
		frappe.set_user(outsider)
		with hooks(CRM), patch.object(frappe, "log_error"):
			list_columns.enrich_rows("CRM Deal", rows, {"_v_next_step", "_v_weighted"})
		self.assertIsNone(rows[0]["_v_next_step"])
		self.assertIsNone(rows[0]["_v_weighted"])


class TestDealQueues(DealsListTestCase):
	def setUp(self):
		super().setUp()
		self.saved_setting = frappe.db.get_single_value("FCRM Settings", deal_queues.SETTINGS_FIELD)
		self.saved_views = [
			frappe.get_doc("CRM View Settings", name).as_dict()
			for name in frappe.get_all(
				"CRM View Settings",
				filters={"crm_seed_key": ["like", f"{deal_queues.KEY_PREFIX}%"]},
				pluck="name",
			)
		]
		frappe.db.delete("CRM View Settings", {"crm_seed_key": ["like", f"{deal_queues.KEY_PREFIX}%"]})
		frappe.db.set_single_value("FCRM Settings", deal_queues.SETTINGS_FIELD, "[]")

	def tearDown(self):
		frappe.db.delete("CRM View Settings", {"crm_seed_key": ["like", f"{deal_queues.KEY_PREFIX}%"]})
		for view in self.saved_views:
			doc = frappe.get_doc(view)
			doc.db_insert()
		frappe.db.set_single_value("FCRM Settings", deal_queues.SETTINGS_FIELD, self.saved_setting)
		super().tearDown()

	def seeded(self):
		return {
			row.crm_seed_key: row
			for row in frappe.get_all(
				"CRM View Settings",
				filters={"crm_seed_key": ["like", f"{deal_queues.KEY_PREFIX}%"]},
				fields=[
					"name",
					"crm_seed_key",
					"public",
					"user",
					"dt",
					"type",
					"filters",
					"columns",
					"label",
				],
			)
		}

	def test_seeding_is_idempotent_and_respects_deletions(self):
		created = deal_queues.ensure_default_queues()
		self.assertEqual(len(created), 5)
		seeded = self.seeded()
		self.assertEqual(set(seeded), {deal_queues.KEY_PREFIX + q["key"] for q in deal_queues.QUEUES})
		for row in seeded.values():
			self.assertEqual((row.public, row.user or "", row.dt, row.type), (1, "", "CRM Deal", "list"))
			self.assertIn("_v_next_step", row.columns)

		self.assertEqual(deal_queues.ensure_default_queues(), [])
		self.assertEqual(len(self.seeded()), 5)

		removed = seeded[deal_queues.KEY_PREFIX + "sin_fecha"].name
		frappe.db.delete("CRM View Settings", {"name": removed})
		self.assertEqual(deal_queues.ensure_default_queues(), [], "a deleted queue is not recreated")
		self.assertEqual(len(self.seeded()), 4)

		# identity is the seed key: renaming the label does not cause a duplicate
		todos = seeded[deal_queues.KEY_PREFIX + "todos"].name
		frappe.db.set_value("CRM View Settings", todos, "label", "Renamed by a manager")
		frappe.db.set_single_value("FCRM Settings", deal_queues.SETTINGS_FIELD, "[]")
		self.assertEqual(deal_queues.ensure_default_queues(), [deal_queues.KEY_PREFIX + "sin_fecha"])
		self.assertEqual(len(self.seeded()), 5)

	def test_queue_predicates_match_the_follow_up_rules(self):
		now = get_datetime()
		start_of_today = get_datetime(f"{today()} 00:00:00")
		overdue = self.make_deal(
			next_activity_task="ZZ-T", next_activity_at=add_to_date(start_of_today, minutes=-1)
		)
		due_today = self.make_deal(next_activity_task="ZZ-T", next_activity_at=f"{today()} 23:59:00")
		undated = self.make_deal(next_activity_task="ZZ-T")
		missing = self.make_deal()
		won_missing = self.make_deal(status=terminal_status("Won"))
		won_overdue = self.make_deal(
			status=terminal_status("Won"),
			next_activity_task="ZZ-T",
			next_activity_at=add_to_date(now, days=-3),
		)
		expected = {
			"todos": {overdue, due_today, undated, missing},
			"vencidos": {overdue},
			"para_hoy": {due_today},
			"sin_fecha": {undated},
			"sin_seguimiento": {missing},
		}
		for queue in deal_queues.QUEUES:
			with self.subTest(queue=queue["key"]):
				names = {row["name"] for row in self.list_names(queue["filters"])["data"]}
				self.assertEqual(names - {won_missing, won_overdue}, expected[queue["key"]])
				if queue["key"] in ("todos", "vencidos", "sin_seguimiento"):
					self.assertFalse(names & {won_missing, won_overdue}, "terminal deals are not open")


class TestListExport(DealsListTestCase):
	def test_headers_are_labels_and_rows_match_get_data(self):
		first, second = self.make_deal(), self.make_deal()
		fields = ["name", "deal_name", "status", "_v_fixture", "_v_uninstalled", "not_a_field"]
		filters = {"name": ["in", [first, second]], "modified": [">=", "@today-1"]}
		with hooks(FIXTURE):
			header, data = build_export(
				"CRM Deal", json.dumps(fields), filters=json.dumps(filters), order_by="creation asc"
			)
			listed = get_data("CRM Deal", filters, "creation asc", page_length=100)
		meta = frappe.get_meta("CRM Deal")
		self.assertEqual(
			header,
			[
				frappe._("ID"),
				frappe._(meta.get_label("deal_name")),
				frappe._(meta.get_label("status")),
				"Fixture",
			],
		)
		self.assertEqual([row[0] for row in data], [row["name"] for row in listed["data"]])
		self.assertEqual([row[3] for row in data], [f"fx-{first}", f"fx-{second}"])

		with hooks(FIXTURE):
			header, data = build_export(
				"CRM Deal", json.dumps(fields), filters=json.dumps(filters), selected_items=[second]
			)
		self.assertEqual([row[0] for row in data], [second])

	def test_csv_stream_and_permissions(self):
		deal = self.make_deal()
		with hooks(FIXTURE):
			export_list(
				"CRM Deal",
				json.dumps([{"key": "name", "label": "Trato"}, "_v_fixture"]),
				filters=json.dumps({"name": deal}),
				file_format="CSV",
			)
		self.assertEqual(frappe.response["type"], "binary")
		self.assertTrue(frappe.response["filename"].endswith(".csv"))
		rows = list(csv.reader(io.StringIO(frappe.response["filecontent"].decode("utf-8-sig"))))
		self.assertEqual(rows, [["Trato", "Fixture"], [deal, f"fx-{deal}"]])

		outsider = self.make_user(None)
		frappe.set_user(outsider)
		with self.assertRaises(frappe.PermissionError):
			export_list("CRM Deal", json.dumps(["name"]), file_format="CSV")

	def test_export_uses_the_same_scope_as_the_list_for_a_restricted_user(self):
		self.make_deal()
		self.make_deal()
		user = self.make_user("Sales User")
		frappe.set_user(user)
		filters = {"name": ["in", self.deals]}
		listed = get_data("CRM Deal", filters, "creation asc", page_length=100)
		_header, data = build_export(
			"CRM Deal", json.dumps(["name"]), filters=json.dumps(filters), order_by="creation asc"
		)
		self.assertEqual([row[0] for row in data], [row["name"] for row in listed["data"]])


class TestPackedViewMigration(DealsListTestCase):
	def insert_view(self, **values):
		doc = frappe.get_doc(
			{
				"doctype": "CRM View Settings",
				"label": f"ZZ view {frappe.generate_hash(length=6)}",
				"dt": "CRM Deal",
				"type": "list",
				"user": "Administrator",
				"filters": "{}",
				"order_by": "modified desc",
				"columns": "[]",
				"rows": "[]",
				"kanban_columns": "[]",
				"kanban_fields": "[]",
				**values,
			}
		)
		doc.insert(ignore_permissions=True)
		self.views.append(doc.name)
		return doc.name

	def packed(self, **blob):
		state = {
			"doco_deal_list": 1,
			"followUp": "all",
			"search": "",
			"view": "list",
			"groupBy": "none",
			"columns": [],
			**blob,
		}
		return json.dumps(state)

	def row(self, name):
		return frappe.db.get_value("CRM View Settings", name, "*", as_dict=True)

	def test_packed_view_becomes_a_standard_view_once(self):
		packed = self.packed(
			followUp="overdue",
			search="Pantalla",
			groupBy="status",
			columns=["value", "customer", "next_activity", "ro", "bogus"],
		)
		name = self.insert_view(
			route_name="Deals List",
			filters=json.dumps({"pipeline": "ZZ", "source": ["in", ["Web"]]}),
			order_by="next_activity_at asc",
			group_by_field="status",
			kanban_fields=packed,
		)
		untouched_list = self.insert_view(route_name="Deals List", kanban_fields="[]")
		classic = self.insert_view(route_name="Deals", kanban_fields=json.dumps(["deal_value"]))
		before = {view: self.row(view) for view in (untouched_list, classic)}

		unpack_deal_list_views.execute()
		row = self.row(name)
		filters = json.loads(row.filters)
		self.assertEqual(filters["pipeline"], "ZZ")
		self.assertEqual(filters["source"], ["in", ["Web"]])
		self.assertEqual(filters["next_activity_task"], ["is", "set"])
		self.assertEqual(filters["next_activity_at"], deal_queues.OVERDUE)
		self.assertEqual(filters["deal_name"], ["like", "%Pantalla%"])
		self.assertEqual(
			[column["key"] for column in json.loads(row.columns)],
			["deal_name", "_v_customer", "_v_repair_order", "_v_repair_status", "deal_value", "_v_next_step"],
		)
		self.assertIn("deal_value", json.loads(row.rows))
		self.assertEqual(
			(row.type, row.group_by_field, row.order_by), ("group_by", "status", "next_activity_at asc")
		)
		self.assertEqual(row.route_name, "Deals")
		self.assertEqual(row.kanban_fields, "[]")
		self.assertEqual(json.loads(row.legacy_view_state)["kanban_fields"], packed)

		unpack_deal_list_views.execute()
		self.assertEqual(self.row(name), row, "a second run changes nothing")
		for view, original in before.items():
			self.assertEqual(self.row(view), original, "views that were never packed are not touched")

	def test_missing_queue_keeps_the_stage_choice_within_open_stages(self):
		open_status, won = open_deal_status(), terminal_status("Won")
		mixed = self.insert_view(
			route_name="Deals List",
			filters=json.dumps({"status": ["in", [open_status, won]]}),
			kanban_fields=self.packed(followUp="missing"),
		)
		plain = self.insert_view(route_name="Deals List", kanban_fields=self.packed(followUp="missing"))
		board = self.insert_view(route_name="Deals List", kanban_fields=self.packed(view="board"))
		unpack_deal_list_views.execute()
		self.assertEqual(json.loads(self.row(mixed).filters)["status"], ["in", [open_status]])
		self.assertEqual(json.loads(self.row(plain).filters)["status"], ["in", "@open_deal_statuses"])
		board_row = self.row(board)
		self.assertEqual((board_row.type, board_row.column_field), ("kanban", "status"))
		self.assertTrue(json.loads(board_row.kanban_columns))
		# the default column set of the old page when none was chosen
		self.assertIn("_v_next_step", [column["key"] for column in json.loads(self.row(plain).columns)])


def mirrored(deal):
	return frappe.db.get_value(
		"CRM Deal", deal, ["next_activity_task", "next_activity_at", "next_activity_title"], as_dict=True
	)


class NextStepCase(DealsListTestCase):
	def tearDown(self):
		frappe.set_user("Administrator")
		for deal in self.deals:
			frappe.db.delete("CRM Task", {"reference_doctype": "CRM Deal", "reference_docname": deal})
		super().tearDown()


class TestNextStep(NextStepCase):
	def test_default_is_tomorrow_ten_and_the_deal_owner(self):
		deal = self.make_deal()
		state = api.get(deal)
		self.assertTrue(state["open"])
		self.assertEqual(state["task"], "")
		self.assertEqual(
			get_datetime(state["default_at"]),
			datetime.datetime.combine(getdate(add_days(nowdate(), 1)), datetime.time(10)),
		)
		state = api.schedule(deal, title="Llamar", at=state["default_at"], activity_type="Call")
		task = frappe.get_doc("CRM Task", state["task"])
		self.assertEqual(task.assigned_to, "Administrator")  # the deal owner
		self.assertEqual(task.status, "Todo")
		self.assertEqual(mirrored(deal).next_activity_title, "Llamar")

	def test_reschedule_moves_the_same_step_and_refuses_a_stale_copy(self):
		deal = self.make_deal()
		first = api.schedule(deal, title="Llamar", at=str(next_step.default_at()))
		later = str(next_step.default_at(3))
		moved = api.schedule(deal, title="Llamar", at=later, task=first["task"], modified=first["modified"])
		self.assertEqual(moved["task"], first["task"])
		self.assertEqual(get_datetime(mirrored(deal).next_activity_at), get_datetime(later))
		with self.assertRaises(frappe.TimestampMismatchError):
			api.schedule(deal, title="Otro", at=later, task=first["task"], modified=first["modified"])

	def test_snooze_keeps_the_clock_and_starts_from_today_when_overdue(self):
		deal = self.make_deal()
		state = api.schedule(deal, title="Llamar", at=str(next_step.default_at(2)))
		snoozed = api.snooze(deal, days=1, task=state["task"], modified=state["modified"])
		self.assertEqual(get_datetime(snoozed["at"]), next_step.default_at(3))

		overdue = datetime.datetime.combine(getdate(add_days(nowdate(), -5)), datetime.time(16, 30))
		frappe.db.set_value("CRM Task", state["task"], "due_date", overdue)
		snoozed = api.snooze(deal, days=1)
		self.assertEqual(
			get_datetime(snoozed["at"]),
			datetime.datetime.combine(getdate(add_days(nowdate(), 1)), datetime.time(16, 30)),
		)

	def test_snooze_without_a_step_gives_the_deal_a_dated_one(self):
		deal = self.make_deal()
		state = api.snooze(deal, days=2)
		self.assertTrue(state["task"])
		self.assertEqual(get_datetime(state["at"]), next_step.default_at(2))
		with self.assertRaises(frappe.ValidationError):
			api.snooze(deal, days=0)

	def test_complete_notes_the_outcome_and_schedules_the_next_in_one_call(self):
		deal = self.make_deal()
		first = api.schedule(deal, title="Llamar", at=str(next_step.default_at()))
		state = api.complete(
			deal,
			task=first["task"],
			modified=first["modified"],
			note="Pidió precio",
			next_step='{"title": "Enviar cotización", "at": "%s", "type": "WhatsApp"}'
			% next_step.default_at(2),
		)
		self.assertEqual(frappe.db.get_value("CRM Task", first["task"], "status"), "Done")
		self.assertNotEqual(state["task"], first["task"])
		self.assertEqual(state["type"], "WhatsApp")
		self.assertEqual(mirrored(deal).next_activity_title, "Enviar cotización")
		self.assertTrue(
			frappe.db.exists(
				"Comment",
				{
					"reference_doctype": "CRM Deal",
					"reference_name": deal,
					"content": ["like", "%Pidió precio%"],
				},
			)
		)
		with self.assertRaises(frappe.ValidationError):
			api.complete(deal, task=first["task"])  # already done

	def test_complete_without_next_leaves_no_step(self):
		deal = self.make_deal()
		first = api.schedule(deal, title="Llamar", at=str(next_step.default_at()))
		state = api.complete(deal, task=first["task"])
		self.assertEqual(state["task"], "")
		self.assertIsNone(mirrored(deal).next_activity_task)

	def test_guards_explain_themselves(self):
		deal = self.make_deal()
		with self.assertRaises(frappe.ValidationError):
			api.schedule(deal, title="", at=str(next_step.default_at()))
		with self.assertRaises(frappe.ValidationError):
			api.schedule(deal, title="Llamar", at=str(now_datetime() - datetime.timedelta(days=1)))
		with self.assertRaises(frappe.ValidationError):
			api.schedule(deal, title="Llamar", at=str(next_step.default_at()), activity_type="Fax")
		other = self.make_deal()
		step = api.schedule(other, title="Llamar", at=str(next_step.default_at()))
		with self.assertRaises(frappe.ValidationError):
			api.snooze(deal, task=step["task"])  # a step of another deal

	def test_won_deal_reads_as_closed(self):
		deal = self.make_deal(status=terminal_status("Won"))
		self.assertFalse(api.get(deal)["open"])

	def test_a_user_who_cannot_write_the_deal_is_refused(self):
		deal = self.make_deal()
		frappe.set_user(self.make_user(None))
		with self.assertRaises(frappe.PermissionError):
			api.snooze(deal)


class TestNextStepBulk(NextStepCase):
	def test_bulk_gives_each_open_deal_without_a_step_one_owned_by_its_owner(self):
		seller = self.make_user("Sales User")
		a, b = self.make_deal(), self.make_deal()
		frappe.db.set_value("CRM Deal", b, "deal_owner", seller, update_modified=False)
		has = self.make_deal()
		api.schedule(has, title="Llamar", at=str(next_step.default_at()))
		won = self.make_deal(status=terminal_status("Won"))
		answer = api.schedule_many(
			deals=f'["{a}", "{b}", "{has}", "{won}", "{a}"]',
			title="Dar seguimiento",
			at=str(next_step.default_at()),
		)
		self.assertEqual(sorted(row["deal"] for row in answer["scheduled"]), sorted([a, b]))
		self.assertEqual(
			sorted((row["deal"], row["reason"]) for row in answer["skipped"]),
			sorted([(has, "has_step"), (won, "closed")]),
		)
		task_b = frappe.db.get_value("CRM Deal", b, "next_activity_task")
		self.assertEqual(frappe.db.get_value("CRM Task", task_b, "assigned_to"), seller)

	def test_bulk_skips_what_the_user_cannot_change_and_validates_once(self):
		deal = self.make_deal()
		with self.assertRaises(frappe.ValidationError):
			api.schedule_many(deals=f'["{deal}"]', title=" ", at=str(next_step.default_at()))
		frappe.set_user(self.make_user(None))
		answer = api.schedule_many(deals=f'["{deal}"]', title="x", at=str(next_step.default_at()))
		self.assertEqual(answer, {"scheduled": [], "skipped": [{"deal": deal, "reason": "denied"}]})

	def test_queue_counts_follow_the_list_filters(self):
		missing = self.make_deal()
		scheduled = self.make_deal()
		api.schedule(scheduled, title="Llamar", at=str(next_step.default_at()))
		counts = api.queue_counts(
			base=f'[["name", "in", ["{missing}", "{scheduled}"]]]',
			queues='{"missing": [["next_activity_task", "is", "not set"]], "planned": [["next_activity_task", "is", "set"]]}',
		)
		self.assertEqual(counts, {"missing": 1, "planned": 1})


class TestNextStepReminders(DealsListTestCase):
	def tearDown(self):
		frappe.set_user("Administrator")
		for deal in self.deals:
			frappe.db.delete("CRM Notification", {"reference_doctype": "CRM Deal", "reference_name": deal})
			frappe.db.delete("CRM Task", {"reference_doctype": "CRM Deal", "reference_docname": deal})
		super().tearDown()

	def step(self, due, *, user=None, status=None, title="Llamar para confirmar"):
		deal = self.make_deal(status=status)
		task = frappe.get_doc(
			{
				"doctype": "CRM Task",
				"title": title,
				"status": "Todo",
				"activity_type": "Call",
				"assigned_to": user or "Administrator",
				"due_date": due,
				"reference_doctype": "CRM Deal",
				"reference_docname": deal,
			}
		)
		task.insert(ignore_permissions=True)
		return deal, str(task.name)

	def avisos(self, deal, user=None):
		filters = {"reference_doctype": "CRM Deal", "reference_name": deal, "type": "Task"}
		if user:
			filters["to_user"] = user
		return frappe.get_all(
			"CRM Notification",
			filters=filters,
			fields=["to_user", "notification_text", "notification_type_doc", "reference_name"],
		)

	def test_a_step_due_soon_reminds_its_assignee_once(self):
		user = self.make_user("Sales User")
		deal, task = self.step(now_datetime() + datetime.timedelta(minutes=5), user=user)
		later, _ = self.step(now_datetime() + datetime.timedelta(hours=3), user=user)
		reminders.remind_due()
		reminders.remind_due()
		sent = self.avisos(deal, user)
		self.assertEqual(len(sent), 1)
		self.assertEqual(sent[0].notification_type_doc, task)
		self.assertIn("Llamar para confirmar", sent[0].notification_text)
		self.assertEqual(self.avisos(later), [])

	def test_a_rescheduled_step_reminds_again(self):
		user = self.make_user("Sales User")
		deal, task = self.step(now_datetime() + datetime.timedelta(minutes=2), user=user)
		reminders.remind_due()
		moved = frappe.get_doc("CRM Task", task)
		moved.due_date = now_datetime() + datetime.timedelta(minutes=9)
		moved.save(ignore_permissions=True)  # the hooks mirror the new time onto the deal
		reminders.remind_due()
		self.assertEqual(len(self.avisos(deal, user)), 2)

	def test_closed_deals_and_settled_steps_stay_quiet(self):
		won, _ = self.step(now_datetime() + datetime.timedelta(minutes=5), status=terminal_status("Won"))
		done, task = self.step(now_datetime() + datetime.timedelta(minutes=5))
		frappe.db.set_value("CRM Task", task, "status", "Done")
		frappe.get_doc("CRM Task", task).save(ignore_permissions=True)  # hooks clear the mirror
		reminders.remind_due()
		self.assertEqual(self.avisos(won), [])
		self.assertEqual(self.avisos(done), [])

	def test_the_reminder_speaks_the_recipient_language(self):
		user = self.make_user("Sales User")
		frappe.db.set_value("User", user, "language", "es-MX")
		deal, _ = self.step(now_datetime() + datetime.timedelta(minutes=5), user=user)
		with patch.object(reminders, "_", side_effect=lambda text, lang=None: f"[{lang}] {text}"):
			reminders.remind_due()
		self.assertTrue(self.avisos(deal, user)[0].notification_text.startswith("[es-MX] "))

	def test_an_overdue_step_reaches_the_hierarchy_manager_once(self):
		seller, boss = self.make_user("Sales User"), self.make_user("Sales Manager")
		overdue = datetime.datetime.combine(getdate(add_days(nowdate(), -3)), datetime.time(10))
		deal, _ = self.step(overdue, user=seller)
		fresh, _ = self.step(datetime.datetime.combine(getdate(nowdate()), datetime.time(0, 1)), user=seller)
		with patch.object(reminders, "managers_of", return_value=[boss]):
			reminders.escalate_overdue()
			reminders.escalate_overdue()
		self.assertEqual(len(self.avisos(deal, boss)), 1)
		self.assertEqual(self.avisos(fresh, boss), [])

	def test_managers_come_from_the_sales_hierarchy_only(self):
		seller = self.make_user("Sales User")
		with patch("crm.permissions.org_hierarchy.hierarchy_enabled", return_value=False):
			self.assertEqual(reminders.managers_of(seller), [])
		self.assertEqual(reminders.managers_of(None), [])


class PaletteHelpersTests(TestCase):
	def test_phone_queries_key_on_national_digits(self):
		self.assertEqual(palette._phone_digits("695 122 3254"), "6951223254")
		self.assertEqual(palette._phone_digits("+52 1 695 122 3254"), "6951223254")
		self.assertEqual(palette._phone_digits("(695) 122-32"), "69512232")
		self.assertIsNone(palette._phone_digits("RO-00123"))
		self.assertIsNone(palette._phone_digits("12 34"))
		self.assertIsNone(palette._phone_digits("karolina"))

	def test_every_word_must_match(self):
		self.assertEqual(palette._words("  karolina   quevedo "), ["karolina", "quevedo"])

	def test_title_skips_a_channel_used_as_title(self):
		row = frappe._dict(name="D-1", deal_name="ana@example.test", email="ana@example.test")
		self.assertEqual(palette.deal_title(row, "Ana López"), "Ana López")
		row = frappe._dict(name="D-2", deal_name="Apple iPhone 12 — Karolina Quevedo")
		self.assertEqual(palette.deal_title(row), "Apple iPhone 12 — Karolina Quevedo")
		self.assertEqual(palette.deal_title(frappe._dict(name="D-3", first_name="Ana")), "Ana")

	def test_short_queries_and_guests_do_not_search(self):
		with patch("crm.api.check_app_permission", return_value=True):
			self.assertEqual(palette.search_deals("k"), [])

	def test_without_ventas_access_nothing_is_returned(self):
		with patch("crm.api.check_app_permission", return_value=False):
			self.assertEqual(palette.search_deals("karolina"), [])


class PaletteSearchTests(IntegrationTestCase):
	"""Run on disposable sites: a real deal, the native permission query, SQL rollback."""

	def setUp(self):
		from crm.tests.test_deals import open_deal_status

		self.previous_user = frappe.session.user
		frappe.set_user("Administrator")
		self.addCleanup(frappe.set_user, self.previous_user)
		self.tag = uuid4().hex[:8]
		self.phone = "695" + str(uuid4().int)[:7]
		contact = frappe.new_doc("Contact")
		contact.first_name, contact.last_name = "Karolina", f"Q{self.tag}"
		contact.append(
			"phone_nos",
			{"phone": f"{self.phone[:3]} {self.phone[3:6]} {self.phone[6:]}", "is_primary_mobile_no": 1},
		)
		contact.insert(ignore_permissions=True)
		deal = frappe.get_doc(
			{
				"doctype": "CRM Deal",
				"status": open_deal_status(),
				"deal_owner": "Administrator",
				"deal_name": f"Apple iPhone 12 — Karolina Q{self.tag}",
				"first_name": "Karolina",
				"last_name": f"Q{self.tag}",
				"contacts": [{"contact": contact.name, "is_primary": 1}],
			}
		)
		deal.flags.ignore_permissions = True
		deal.insert()
		self.deal = deal.name

	def _names(self, q):
		return [row["name"] for row in palette.search_deals(q)]

	def test_name_words_phone_spellings_and_deal_id_find_the_deal(self):
		for q in (
			f"karolina q{self.tag}",
			f"q{self.tag} iphone",
			self.phone,
			f"+52 1 {self.phone}",
			self.deal,
		):
			with self.subTest(q=q):
				self.assertIn(self.deal, self._names(q))

	def test_unrelated_text_does_not_match(self):
		self.assertNotIn(self.deal, self._names(f"zz{self.tag}"))


ROLE = "Agenda People Test Role"


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestAgendaPeople(IntegrationTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		if not frappe.db.exists("Role", ROLE):
			frappe.get_doc({"doctype": "Role", "role_name": ROLE, "desk_access": 1}).insert(
				ignore_permissions=True
			)
		self.worker = self.user("agenda-event-only")
		self.coworker = self.user("agenda-people-coworker")
		self.revoke_owner_contact_reads()
		self.contact = frappe.get_doc(
			{"doctype": "Contact", "first_name": "Agenda People Contacto " + uuid4().hex[:6]}
		).insert(ignore_permissions=True)

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		frappe.clear_cache(doctype="Contact")

	def revoke_owner_contact_reads(self):
		"""Stock Contact grants «All» an if-owner read; this worker must have none at all.
		Rolled back with the test; the cache is cleared in tearDown."""
		frappe.permissions.setup_custom_perms("Contact")
		for name in frappe.get_all(
			"Custom DocPerm", filters={"parent": "Contact", "role": "All"}, pluck="name"
		):
			frappe.db.set_value("Custom DocPerm", name, {"read": 0, "select": 0})
		frappe.clear_cache(doctype="Contact")

	def user(self, prefix: str) -> str:
		email = f"{prefix}-{uuid4().hex[:6]}@example.test"
		doc = frappe.get_doc(
			{
				"doctype": "User",
				"email": email,
				"first_name": "Agenda People " + prefix,
				"user_type": "System User",
				"send_welcome_email": 0,
			}
		).insert(ignore_permissions=True)
		doc.add_roles(ROLE)
		return email

	def test_event_only_worker_finds_coworkers_without_contacts(self):
		frappe.set_user(self.worker)
		self.assertTrue(frappe.has_permission("Event", "read"))
		self.assertFalse(frappe.has_permission("Contact", "read"))
		people = search_people("Agenda People")["people"]
		self.assertIn(self.coworker, [row["name"] for row in people if row["doctype"] == "User"])
		self.assertNotIn("Contact", {row["doctype"] for row in people})

	def test_select_only_worker_gets_coworkers_and_no_contact_details(self):
		frappe.permissions.add_permission("Contact", ROLE, ptype="select")
		# Custom DocPerm defaults read to 1; a select-only role has select and nothing else.
		for name in frappe.get_all(
			"Custom DocPerm", filters={"parent": "Contact", "role": ROLE}, pluck="name"
		):
			frappe.db.set_value("Custom DocPerm", name, {"read": 0, "select": 1})
		frappe.clear_cache(doctype="Contact")
		frappe.set_user(self.worker)
		self.assertFalse(frappe.has_permission("Contact", "read"))
		people = search_people("Agenda People")["people"]
		self.assertIn(self.coworker, [row["name"] for row in people if row["doctype"] == "User"])
		self.assertNotIn("Contact", {row["doctype"] for row in people})
