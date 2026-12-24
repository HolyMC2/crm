"""The frequent scheduled sweeps: one job per beat, and the idle exits that keep an empty site cheap."""

import unittest
from unittest.mock import patch
from uuid import uuid4

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import add_to_date, now_datetime

from crm import hooks, scheduling
from crm.api import event as event_api
from crm.api import outbox
from crm.lead_syncing import background_sync
from crm.utils import idle_gate

# The sweeps the idle-cron audit covered: each still runs, from a hook or from a dispatcher.
AUDITED = (
	"crm.api.event.trigger_offset_event_notifications",
	"crm.api.outbox.recover_intents",
	"crm.integrations.webhooks.recover",
	"crm.lead_syncing.background_sync.sync_leads_from_sources_5_minutes",
	"crm.inbox.snooze.wake_due",
	"crm.inbox.waiting.alert_overdue",
	"crm.lead_syncing.background_sync.sync_leads_from_sources_10_minutes",
	"crm.lead_syncing.background_sync.sync_leads_from_sources_15_minutes",
	"crm.pipeline.services.reminders.remind_due",
	"crm.morning.send_due",
)


def _hooked():
	events = hooks.scheduler_events
	found = list(events.get("all", []))
	for methods in events["cron"].values():
		found.extend(methods)
	for key, methods in events.items():
		if key not in ("cron", "all"):
			found.extend(methods)
	return found


class TestSchedulerHooks(unittest.TestCase):
	def test_the_cheap_sweeps_share_one_job_per_beat(self):
		cron = hooks.scheduler_events["cron"]
		self.assertEqual(cron["* * * * *"], ["crm.scheduling.every_minute"])
		self.assertIn("crm.scheduling.every_five_minutes", cron["*/5 * * * *"])
		# Event reminders stay on the original «all» beat so email timing does not multiply.
		self.assertEqual(hooks.scheduler_events["all"], ["crm.api.event.trigger_offset_event_notifications"])

	def test_every_audited_sweep_still_runs_from_a_hook_or_a_dispatcher(self):
		runs = set(_hooked()) | set(scheduling.EVERY_MINUTE) | set(scheduling.EVERY_FIVE_MINUTES)
		self.assertEqual([method for method in AUDITED if method not in runs], [])

	def test_a_sweep_is_run_by_one_beat_only(self):
		hooked = [method for method in _hooked() if method in AUDITED]
		dispatched = list(scheduling.EVERY_MINUTE) + list(scheduling.EVERY_FIVE_MINUTES)
		self.assertEqual(sorted(set(hooked) & set(dispatched)), [])
		self.assertEqual(len(dispatched), len(set(dispatched)))

	def test_every_hooked_and_dispatched_method_resolves(self):
		for method in [*_hooked(), *scheduling.EVERY_MINUTE, *scheduling.EVERY_FIVE_MINUTES]:
			if method.startswith("crm."):
				self.assertTrue(callable(frappe.get_attr(method)), method)

	def test_a_migrate_forgets_the_kept_idle_answers(self):
		self.assertIn("crm.utils.idle_gate.clear_on_event", hooks.after_migrate)


class TestDispatcher(unittest.TestCase):
	def test_one_failing_sweep_does_not_stop_the_next(self):
		calls = []

		def get_attr(method):
			def run():
				calls.append(method)
				if method == "first":
					raise RuntimeError("boom")

			return run

		with (
			patch.object(scheduling.frappe, "get_attr", side_effect=get_attr),
			patch.object(scheduling.frappe.db, "commit") as commit,
			patch.object(scheduling.frappe.db, "rollback") as rollback,
			patch.object(scheduling.frappe, "log_error") as log_error,
		):
			scheduling._run(("first", "second"))
		self.assertEqual(calls, ["first", "second"])
		commit.assert_called_once()
		rollback.assert_called_once()
		self.assertIn("first", log_error.call_args.kwargs["title"])

	def test_the_dispatchers_run_their_sweeps_in_order(self):
		with patch.object(scheduling, "_run") as run:
			scheduling.every_minute()
			scheduling.every_five_minutes()
		self.assertEqual(
			[call.args[0] for call in run.call_args_list],
			[scheduling.EVERY_MINUTE, scheduling.EVERY_FIVE_MINUTES],
		)


class TestIdleGate(IntegrationTestCase):
	def setUp(self):
		idle_gate.forget()

	def tearDown(self):
		idle_gate.forget()

	def test_an_answer_is_probed_once_until_forgotten(self):
		calls = []

		def probe():
			calls.append(1)
			return ["Hourly"]

		self.assertEqual(idle_gate.remembered("sample", probe), ["Hourly"])
		self.assertEqual(idle_gate.remembered("sample", probe), ["Hourly"])
		self.assertEqual(len(calls), 1)
		idle_gate.forget("sample")
		idle_gate.remembered("sample", probe)
		self.assertEqual(len(calls), 2)

	def test_an_empty_answer_is_kept_too(self):
		calls = []

		def probe():
			calls.append(1)
			return []

		idle_gate.remembered("empty", probe)
		idle_gate.remembered("empty", probe)
		self.assertEqual(len(calls), 1)

	def test_forget_with_no_name_drops_every_answer(self):
		calls = []
		for name in ("a", "b"):
			idle_gate.remembered(name, lambda: calls.append(1) or True)
		idle_gate.forget()
		for name in ("a", "b"):
			idle_gate.remembered(name, lambda: calls.append(1) or True)
		self.assertEqual(len(calls), 4)

	def test_a_missing_table_is_asked_again_and_an_existing_one_is_kept(self):
		with patch.object(idle_gate.frappe.db, "table_exists", return_value=False) as exists:
			self.assertFalse(idle_gate.table_ready("CRM Sample"))
			self.assertFalse(idle_gate.table_ready("CRM Sample"))
			self.assertEqual(exists.call_count, 2)
		with patch.object(idle_gate.frappe.db, "table_exists", return_value=True) as exists:
			self.assertTrue(idle_gate.table_ready("CRM Sample"))
			self.assertTrue(idle_gate.table_ready("CRM Sample"))
			self.assertEqual(exists.call_count, 1)


class TestLeadSyncGate(IntegrationTestCase):
	def setUp(self):
		idle_gate.forget()
		self.made = []

	def tearDown(self):
		for name in self.made:
			frappe.delete_doc("Lead Sync Source", name, force=True, ignore_permissions=True)
		idle_gate.forget()

	def source(self, frequency="Every 5 Minutes", enabled=1):
		with patch(
			"crm.lead_syncing.doctype.lead_sync_source.lead_sync_source.fetch_and_store_pages_from_facebook"
		):
			doc = frappe.get_doc(
				{
					"doctype": "Lead Sync Source",
					"__newname": f"idle-sweep-{uuid4().hex[:8]}",
					"type": "Facebook",
					"access_token": "not-a-real-token",
					"enabled": enabled,
					"background_sync_frequency": frequency,
				}
			).insert(ignore_permissions=True)
		self.made.append(doc.name)
		return doc

	def test_a_tick_for_an_unused_frequency_asks_for_no_source(self):
		with (
			patch.object(background_sync, "enabled_frequencies", return_value=["Hourly"]),
			patch.object(background_sync.frappe, "get_all") as get_all,
		):
			background_sync.sync_leads_from_sources_5_minutes()
		get_all.assert_not_called()

	def test_a_tick_for_a_used_frequency_syncs_its_sources(self):
		with (
			patch.object(background_sync, "enabled_frequencies", return_value=["Every 5 Minutes"]),
			patch.object(background_sync.frappe, "get_all", return_value=[]) as get_all,
		):
			background_sync.sync_leads_from_sources_5_minutes()
		get_all.assert_called_once()

	def test_saving_deleting_a_source_changes_the_kept_answer_at_once(self):
		base = set(background_sync.enabled_frequencies())  # kept now
		doc = self.source("Every 10 Minutes")
		self.assertEqual(set(background_sync.enabled_frequencies()), base | {"Every 10 Minutes"})
		doc.enabled = 0
		doc.save(ignore_permissions=True)
		self.assertEqual(set(background_sync.enabled_frequencies()), base)
		doc.enabled = 1
		doc.save(ignore_permissions=True)
		self.assertIn("Every 10 Minutes", background_sync.enabled_frequencies())
		frappe.delete_doc("Lead Sync Source", doc.name, force=True, ignore_permissions=True)
		self.made.remove(doc.name)
		self.assertEqual(set(background_sync.enabled_frequencies()), base)


class TestEventSweepIdleExit(IntegrationTestCase):
	user = "idle-sweep@example.test"

	def setUp(self):
		self.made = []

	def tearDown(self):
		for name in self.made:
			frappe.delete_doc("Event", name, force=True, ignore_permissions=True)

	def event(self, starts, ends, status="Open", mine=True, participant=False):
		doc = frappe.get_doc(
			{
				"doctype": "Event",
				"subject": "Idle sweep sample",
				"event_type": "Private",
				"status": status,
				"starts_on": starts,
				"ends_on": ends,
				"event_participants": (
					[{"reference_doctype": "User", "reference_docname": "Administrator", "email": self.user}]
					if participant
					else []
				),
			}
		).insert(ignore_permissions=True)
		if mine:
			frappe.db.set_value("Event", doc.name, "owner", self.user, update_modified=False)
		self.made.append(doc.name)
		return doc

	def test_no_event_ahead_means_no_work(self):
		now = now_datetime()
		self.event(add_to_date(now, hours=-3), add_to_date(now, hours=-2))
		self.assertFalse(event_api._has_pending_events(self.user, now))

	def test_an_event_ahead_or_in_progress_is_work(self):
		now = now_datetime()
		self.event(add_to_date(now, hours=2), add_to_date(now, hours=3))
		self.assertTrue(event_api._has_pending_events(self.user, now))

	def test_an_event_in_progress_is_work(self):
		now = now_datetime()
		self.event(add_to_date(now, hours=-1), add_to_date(now, hours=1))
		self.assertTrue(event_api._has_pending_events(self.user, now))

	def test_a_cancelled_event_is_not_work(self):
		now = now_datetime()
		self.event(add_to_date(now, hours=2), add_to_date(now, hours=3), status="Cancelled")
		self.assertFalse(event_api._has_pending_events(self.user, now))

	def test_another_persons_event_is_not_work_but_a_joined_one_is(self):
		now = now_datetime()
		self.event(add_to_date(now, hours=2), add_to_date(now, hours=3), mine=False)
		self.assertFalse(event_api._has_pending_events(self.user, now))
		self.event(add_to_date(now, hours=4), add_to_date(now, hours=5), mine=False, participant=True)
		self.assertTrue(event_api._has_pending_events(self.user, now))

	def test_the_sweep_stops_before_its_join_query_when_there_is_no_work(self):
		with (
			patch.object(event_api, "_has_pending_events", return_value=False),
			patch.object(event_api.frappe.db, "sql") as sql,
		):
			event_api.trigger_offset_event_notifications()
		sql.assert_not_called()

	def test_the_sweep_still_reads_events_when_there_is_work(self):
		with (
			patch.object(event_api, "_has_pending_events", return_value=True),
			patch.object(event_api.frappe.db, "sql", return_value=[]) as sql,
		):
			event_api.trigger_offset_event_notifications()
		# the «minutes» and the «hours» pass
		self.assertEqual(sql.call_count, 2)


class TestOutboxSweepIdleExit(unittest.TestCase):
	def sweep(self, rows):
		"""Run the sweep with `rows` answering its queries in turn; returns the mocks."""
		with (
			patch.object(outbox, "_worker_only"),
			patch.object(outbox.idle_gate, "table_ready", return_value=True),
			# The shop's time zone would be one more query on a cold cache.
			patch.object(outbox, "now_datetime", return_value=now_datetime()),
			patch.object(outbox.frappe.db, "sql", side_effect=rows) as sql,
			patch.object(outbox, "_enqueue") as enqueue,
			patch.object(outbox, "release_dead_reservations") as release,
			patch.object(outbox, "_repair_history") as repair,
		):
			outbox.recover_intents()
		return sql, enqueue, release, repair

	def test_a_site_that_never_sent_anything_stops_after_two_cheap_queries(self):
		sql, enqueue, release, repair = self.sweep([(), ()])
		self.assertEqual(sql.call_count, 2)
		enqueue.assert_not_called()
		release.assert_not_called()
		repair.assert_not_called()

	def test_a_site_with_history_still_repairs_and_releases(self):
		sql, enqueue, release, repair = self.sweep([(), ((1,),)])
		enqueue.assert_called_once_with(())
		release.assert_called_once()
		repair.assert_called_once()

	def test_a_due_intent_is_enqueued(self):
		_sql, enqueue, release, repair = self.sweep([(("intent-1",),)])
		enqueue.assert_called_once_with(("intent-1",))
		release.assert_called_once()
		repair.assert_called_once()

	def test_a_missing_table_does_nothing(self):
		with (
			patch.object(outbox, "_worker_only"),
			patch.object(outbox.idle_gate, "table_ready", return_value=False),
			patch.object(outbox.frappe.db, "sql") as sql,
		):
			outbox.recover_intents()
		sql.assert_not_called()
