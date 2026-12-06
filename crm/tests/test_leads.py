"""Native standalone conversion authorization, continuity and SQL concurrency.

G7 — retention for Failed Lead Sync Log.

Run:
  bench --site <site> run-tests --app crm --module crm.tests.test_leads

CRM's automatic owner assignments are marked; a person's assignment is not.
"""

from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest import TestCase
from unittest.mock import patch
from uuid import uuid4

import frappe
from frappe import _
from frappe.desk.form.assign_to import add as assign_add
from frappe.tests import IntegrationTestCase
from frappe.utils import add_to_date, now_datetime, nowdate, strip_html

from crm.fcrm.doctype.crm_lead.crm_lead import convert_to_deal
from crm.lead.conversion import get_conversion_context
from crm.owner_assignment import FIELD, backfill


def make_lead(key=None, **values):
	key = key or uuid4().hex
	return frappe.get_doc(
		{
			"doctype": "CRM Lead",
			"first_name": "Conversion " + key,
			"email": key + "@example.invalid",
			"lead_owner": "Administrator",
			**values,
		}
	).insert()


def make_contact(email, title):
	return frappe.get_doc(
		{
			"doctype": "Contact",
			"first_name": title,
			"email_ids": [{"email_id": email, "is_primary": 1}],
		}
	).insert()


class TestLeadConversion(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		super().tearDown()

	def test_repeat_ignores_stale_timestamp_and_keeps_one_deal(self):
		lead = make_lead()
		request = {"lead": lead.name, "expected_modified": str(lead.modified), "request_id": str(uuid4())}
		first = convert_to_deal(**request)
		self.assertEqual(convert_to_deal(**request), first)
		self.assertEqual(frappe.db.count("CRM Deal", {"lead": lead.name}), 1)
		self.assertEqual(get_conversion_context(lead.name)["existing_deal"], first)

	def test_shared_email_requires_selection_and_never_merges_people(self):
		lead = make_lead()
		one = make_contact(lead.email, "First " + uuid4().hex)
		two = make_contact(lead.email, "Second " + uuid4().hex)
		review = get_conversion_context(lead.name)
		self.assertEqual({row.name for row in review["contacts"]}, {one.name, two.name})
		with self.assertRaises(frappe.ValidationError):
			convert_to_deal(lead.name)
		self.assertFalse(frappe.db.get_value("CRM Lead", lead.name, "converted"))
		deal = frappe.get_doc("CRM Deal", convert_to_deal(lead.name, existing_contact=two.name))
		self.assertEqual(deal.contact, two.name)
		self.assertTrue(frappe.db.exists("Contact", one.name))
		self.assertEqual(frappe.db.get_value("CRM Lead", lead.name, "first_name"), lead.first_name)

	def test_explicit_new_person_with_shared_email_does_not_reuse_contact(self):
		lead = make_lead()
		other = make_contact(lead.email, "Other " + uuid4().hex)
		deal = frappe.get_doc("CRM Deal", convert_to_deal(lead.name, create_new_contact=True))
		self.assertNotEqual(deal.contact, other.name)

	def test_organization_is_selected_explicitly(self):
		name = "Organization " + uuid4().hex
		organization = frappe.get_doc({"doctype": "CRM Organization", "organization_name": name}).insert()
		lead = make_lead(organization=name)
		with self.assertRaises(frappe.ValidationError):
			convert_to_deal(lead.name)
		result = convert_to_deal(lead.name, existing_organization=organization.name)
		self.assertEqual(frappe.db.get_value("CRM Deal", result, "organization"), organization.name)

	def test_stale_lead_and_protected_client_fields_fail_before_effect(self):
		lead = make_lead()
		with self.assertRaises(frappe.TimestampMismatchError):
			convert_to_deal(lead.name, expected_modified="2000-01-01 00:00:00")
		with self.assertRaises(frappe.ValidationError):
			convert_to_deal(lead.name, deal={"lead": "another-lead"})
		self.assertFalse(frappe.db.get_value("CRM Lead", lead.name, "converted"))
		self.assertEqual(frappe.db.count("CRM Deal", {"lead": lead.name}), 0)

	def test_open_tasks_move_once_finished_work_stays_and_projection_refreshes(self):
		lead = make_lead()

		def task(title, status, due=None):
			return frappe.get_doc(
				{
					"doctype": "CRM Task",
					"title": title,
					"status": status,
					"reference_doctype": "CRM Lead",
					"reference_docname": lead.name,
					"due_date": due,
					"assigned_to": "Administrator",
					"description": "Preserve notes",
				}
			).insert()

		dated = task("Dated", "Todo", "2030-01-01 10:00:00")
		undated = task("Undated", "Backlog")
		finished = task("Finished", "Done")
		name = convert_to_deal(lead.name)
		self.assertEqual(convert_to_deal(lead.name), name)
		for row in (dated, undated):
			row.reload()
			self.assertEqual((row.reference_doctype, row.reference_docname), ("CRM Deal", name))
			self.assertEqual((row.assigned_to, row.description), ("Administrator", "Preserve notes"))
		self.assertEqual(finished.reload().reference_docname, lead.name)
		self.assertFalse(frappe.db.get_value("CRM Lead", lead.name, "next_activity_task"))
		self.assertEqual(str(frappe.db.get_value("CRM Deal", name, "next_activity_task")), str(dated.name))
		dated.status = "Done"
		dated.save()
		self.assertEqual(str(frappe.db.get_value("CRM Deal", name, "next_activity_task")), str(undated.name))
		undated.status = "Done"
		undated.save()
		self.assertFalse(frappe.db.get_value("CRM Deal", name, "next_activity_task"))

	def test_task_from_stale_lead_tab_and_reopened_history_use_canonical_deal(self):
		lead = make_lead()
		finished = frappe.get_doc(
			{
				"doctype": "CRM Task",
				"title": "History",
				"status": "Done",
				"reference_doctype": "CRM Lead",
				"reference_docname": lead.name,
			}
		).insert()
		name = convert_to_deal(lead.name)
		late = frappe.get_doc(
			{
				"doctype": "CRM Task",
				"title": "From stale tab",
				"status": "Todo",
				"reference_doctype": "CRM Lead",
				"reference_docname": lead.name,
			}
		).insert()
		self.assertEqual((late.reference_doctype, late.reference_docname), ("CRM Deal", name))
		finished.status = "Todo"
		finished.save()
		self.assertEqual((finished.reference_doctype, finished.reference_docname), ("CRM Deal", name))
		self.assertFalse(frappe.db.get_value("CRM Lead", lead.name, "next_activity_task"))

	def test_deadlock_is_a_reviewable_stale_error_without_implicit_retry(self):
		with patch("crm.lead.conversion.convert", side_effect=frappe.QueryDeadlockError) as command:
			with self.assertRaises(frappe.TimestampMismatchError):
				convert_to_deal("synthetic-lead")
		command.assert_called_once()

	def test_pipeline_scope_and_owner_are_preserved(self):
		lead = make_lead()
		deal = frappe.get_doc("CRM Deal", convert_to_deal(lead.name))
		self.assertEqual(
			(deal.pipeline, deal.sales_company, deal.deal_owner),
			(lead.pipeline, lead.sales_company, lead.lead_owner),
		)

	def test_create_permission_is_not_elevated_by_legacy_doc_flag(self):
		lead = make_lead()
		user = frappe.get_doc(
			{
				"doctype": "User",
				"email": uuid4().hex + "@example.invalid",
				"first_name": "Conversion restricted",
				"send_welcome_email": 0,
			}
		).insert()
		frappe.share.add("CRM Lead", lead.name, user=user.name, read=1, write=1)
		lead.flags.ignore_permissions = True
		frappe.set_user(user.name)
		with self.assertRaises(frappe.PermissionError):
			convert_to_deal(lead.name, doc=lead)
		frappe.set_user("Administrator")
		self.assertEqual(frappe.db.count("CRM Deal", {"lead": lead.name}), 0)

	def test_link_permission_checked_even_for_explicit_target(self):
		lead = make_lead()
		contact = make_contact("other@example.invalid", "Restricted " + uuid4().hex)
		original = type(contact).check_permission

		def deny(doc, permission, *args, **kwargs):
			if doc.doctype == "Contact" and doc.name == contact.name:
				raise frappe.PermissionError("restricted contact")
			return original(doc, permission, *args, **kwargs)

		# Native SQL/controllers, permission denial injected at the document boundary.
		with patch.object(type(contact), "check_permission", deny), self.assertRaises(frappe.PermissionError):
			convert_to_deal(lead.name, existing_contact=contact.name)
		self.assertEqual(frappe.db.count("CRM Deal", {"lead": lead.name}), 0)


class TestLeadConversionConcurrency(TestCase):
	def test_two_connections_create_exactly_one_result(self):
		"""Commits only unique synthetic fixture rows in the isolated native test site."""
		frappe.set_user("Administrator")
		lead = make_lead()
		frappe.db.commit()  # nosemgrep: cross-connection synthetic concurrency fixture
		site, sites_path = frappe.local.site, frappe.local.sites_path
		barrier = Barrier(2)

		def run():
			frappe.init(site=site, sites_path=sites_path)
			frappe.connect()
			try:
				frappe.set_user("Administrator")
				barrier.wait(timeout=15)
				result = convert_to_deal(lead.name)
				frappe.db.commit()  # nosemgrep: simulate the native request commit
				return result
			finally:
				frappe.destroy()

		try:
			with ThreadPoolExecutor(max_workers=2) as pool:
				futures = [pool.submit(run), pool.submit(run)]
				results = [future.result(timeout=45) for future in futures]
			frappe.db.rollback()  # discard parent read view, observe both committed requests
			self.assertEqual(results[0], results[1])
			self.assertEqual(frappe.db.count("CRM Deal", {"lead": lead.name}), 1)
		finally:
			frappe.db.rollback()
			contacts = []
			for row in frappe.get_all("CRM Deal", filters={"lead": lead.name}, fields=["name", "contact"]):
				contacts.append(row.contact)
				frappe.delete_doc("CRM Deal", row.name, force=True)
			frappe.delete_doc("CRM Lead", lead.name, force=True)
			for name in contacts:
				if name and frappe.db.exists("Contact", name):
					frappe.delete_doc("Contact", name, force=True)
			frappe.db.commit()  # nosemgrep: remove this test's committed synthetic fixtures


DOCTYPE = "Failed Lead Sync Log"

TABLE = "tabFailed Lead Sync Log"

DEFAULT_DAYS = 30

# Every fixture row carries this prefix so the assertions can ignore whatever
# real rows the site already holds — clear_old_logs deletes by age, not by
# ownership, so it will (correctly) take the site's old rows too.
PREFIX = "g7ret-flsl-"


class TestFailedLeadSyncLogRetention(IntegrationTestCase):
	"""G7 retention for Failed Lead Sync Log.

	Rows hold the ad platform's raw lead payload (name, phone, email)
	plus a traceback, and their only action is retry_sync — which is
	worthless weeks later. Thirty days is the shortest window in the
	registry for exactly that reason.

	IntegrationTestCase rolls each test back. `clear_old_logs` commits by
	design (a long backlog must not sit in one transaction), so every call
	goes through `_clear`, which patches frappe.db.commit to a no-op —
	otherwise the test would permanently delete this site's real rows.

	Fixtures are inserted with raw SQL: the subject here is the purge, not
	the controller's insert-time validation, and a raw row keeps the test
	free of Failed Lead Sync Log's link fixtures.
	"""

	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		self._wipe()

	def tearDown(self):
		self._wipe()
		super().tearDown()

	# ── helpers ──────────────────────────────────────────────────────────

	def _wipe(self):
		frappe.db.sql(f"DELETE FROM `{TABLE}` WHERE name LIKE %s", (PREFIX + "%",))

	def _row(self, suffix, age_days, age_hours=0):
		"""Insert a fixture row aged on THE SITE'S CLOCK.

		`creation` is written by frappe from now_datetime() — a naive datetime
		on the site's timezone — and clear_old_logs builds its cutoff the same
		way. MariaDB's own NOW() is UTC on this estate (time_zone=SYSTEM), so
		ageing a fixture with DATE_SUB(NOW(), ...) put it on a DIFFERENT clock
		than the code under test, which left the window's LAST DAY untestable:
		the edge row lived or died depending on the hour the suite ran.
		`age_hours` is added to the age, so a NEGATIVE value makes the row that
		much younger than `age_days`."""
		name = PREFIX + suffix
		created = add_to_date(now_datetime(), days=-age_days, hours=-age_hours)
		frappe.db.sql(
			f"""INSERT INTO `{TABLE}`
			    (name, creation, modified, owner, modified_by, docstatus)
			    VALUES (%s, %s, %s, 'Administrator', 'Administrator', 0)""",
			(name, created, now_datetime()),
		)
		return name

	def _surviving(self):
		return {
			r[0] for r in frappe.db.sql(f"SELECT name FROM `{TABLE}` WHERE name LIKE %s", (PREFIX + "%",))
		}

	def _controller(self):
		from frappe.model.base_document import get_controller

		return get_controller(DOCTYPE)

	def _clear(self, days=None):
		with patch.object(frappe.db, "commit"):
			if days is None:
				self._controller().clear_old_logs()
			else:
				self._controller().clear_old_logs(days)

	def _clear_count(self, days=None):
		"""_clear, but hand back what clear_old_logs returned."""
		with patch.object(frappe.db, "commit"):
			if days is None:
				return self._controller().clear_old_logs()
			return self._controller().clear_old_logs(days)

	# ── tests ────────────────────────────────────────────────────────────

	def test_log_settings_accepts_this_doctype(self):
		"""The contract that actually matters. Log Settings validates every
		logs_to_clear row against its LogType protocol and SILENTLY DELETES
		the ones that fail, so a boat LOG_RETENTION entry for a doctype that
		fails this check registers nothing and sweeps nothing."""
		from frappe.core.doctype.log_settings.log_settings import _supports_log_clearing

		# @site_cache memoises per process; a stale False would make this pass
		# or fail for the wrong reason.
		_supports_log_clearing.clear_cache()
		self.assertTrue(
			_supports_log_clearing(DOCTYPE),
			f"{DOCTYPE} has no clear_old_logs staticmethod — Log Settings will drop it",
		)

	def test_rows_past_the_window_go_and_recent_rows_stay(self):
		old = self._row("old", DEFAULT_DAYS + 40)
		edge = self._row("edge", DEFAULT_DAYS + 1)
		fresh = self._row("fresh", 1)
		inside = self._row("inside", max(DEFAULT_DAYS - 10, 1))
		self.assertEqual(self._surviving(), {old, edge, fresh, inside})
		self._clear(DEFAULT_DAYS)
		self.assertEqual(self._surviving(), {fresh, inside})

	def test_default_window_is_used_when_days_is_unset(self):
		old = self._row("old", DEFAULT_DAYS + 40)
		fresh = self._row("fresh", 1)
		self._clear()
		self.assertEqual(self._surviving(), {fresh})
		self.assertFalse(frappe.db.exists(DOCTYPE, old))

	def test_zero_or_negative_days_disables_the_purge(self):
		old = self._row("old", DEFAULT_DAYS + 400)
		fresh = self._row("fresh", 1)
		self._clear(0)
		self.assertEqual(self._surviving(), {old, fresh})
		self._clear(-7)
		self.assertEqual(self._surviving(), {old, fresh})

	def test_second_run_is_idempotent(self):
		self._row("old", DEFAULT_DAYS + 40)
		fresh = self._row("fresh", 1)
		self._clear(DEFAULT_DAYS)
		self.assertEqual(self._surviving(), {fresh})
		self._clear(DEFAULT_DAYS)
		self.assertEqual(self._surviving(), {fresh})

	def test_nothing_eligible_removes_nothing(self):
		fresh = {self._row("a", 1), self._row("b", 3)}
		self._clear(DEFAULT_DAYS)
		self.assertEqual(self._surviving(), fresh)

	def test_batching_clears_more_rows_than_one_batch(self):
		"""The loop must keep going past DELETE_BATCH. Asserting it with
		5000 fixture rows would be slow, so the batch size is lowered for
		the duration of the call — the loop is what is under test."""
		module = __import__(self._controller().__module__, fromlist=["x"])
		names = {self._row(f"bulk{i}", DEFAULT_DAYS + 30) for i in range(7)}
		fresh = self._row("fresh", 1)
		with patch.object(module, "DELETE_BATCH", 3):
			self._clear(DEFAULT_DAYS)
		self.assertEqual(self._surviving(), {fresh})
		for name in names:
			self.assertFalse(frappe.db.exists(DOCTYPE, name))

	def test_the_window_edge_is_measured_in_hours_on_the_site_clock(self):
		"""The LAST DAY of the window — what two different clocks got wrong.

		A row one hour INSIDE `days` must stay and one hour PAST it must go, at
		every wall-clock hour, whether the site's timezone is ahead of UTC
		(Asia/Kolkata on doco-mirror) or behind it (America/Mazatlan on the
		tenants). Two cutoffs broke that: `add_days(today(), -days)` truncated
		to site midnight, so a row `days` old plus an hour survived for as many
		hours as the site's day was old — the books_chat_log failure w15
		reported — and a `DATE_SUB(NOW(), ...)` cutoff measures from MariaDB's
		UTC, which purges up to 7 h EARLY on a Mazatlan tenant. Both are now
		built from now_datetime(), the clock `creation` itself carries."""
		just_inside = self._row("edge_inside", DEFAULT_DAYS, age_hours=-1)  # days - 1 h
		just_outside = self._row("edge_outside", DEFAULT_DAYS, age_hours=1)  # days + 1 h
		self._clear(DEFAULT_DAYS)
		survivors = self._surviving()
		self.assertIn(just_inside, survivors, "one hour INSIDE the window must survive")
		self.assertNotIn(just_outside, survivors, "one hour PAST the window must go")

	def test_the_purge_returns_its_count_as_data(self):
		"""A purge summary must be reachable without scraping stdout, because
		the obvious alternative does not work: `frappe.logger(...).info(...)`
		writes NOTHING on the lab, on cell-0 or on the boat site (frappe's
		default level is WARNING only when _dev_server is set, ERROR
		otherwise, and DEV_SERVER is unset), and frappe caches one
		logger+handler per (module, site). frappe's clear_logs() ignores this
		return value; a manual bench call and these tests do not."""
		self.assertEqual(self._clear_count(DEFAULT_DAYS), 0)
		self._row("old_a", DEFAULT_DAYS + 40)
		self._row("old_b", DEFAULT_DAYS + 41)
		self._row("fresh", 1)
		self.assertEqual(self._clear_count(DEFAULT_DAYS), 2)
		self.assertEqual(self._clear_count(DEFAULT_DAYS), 0, "idempotent")
		self.assertEqual(self._clear_count(0), 0, "disabled returns 0, not None")


OWNER = "owner-assignment-owner@example.test"

HELPER = "owner-assignment-helper@example.test"


def _user(email):
	if not frappe.db.exists("User", email):
		user = frappe.get_doc(
			{"doctype": "User", "email": email, "first_name": email.split("@")[0], "send_welcome_email": 0}
		)
		user.flags.ignore_permissions = True
		user.insert()
	frappe.get_doc("User", email).add_roles("Sales User")


class OwnerAssignmentTestCase(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		_user(OWNER)
		_user(HELPER)

	def tearDown(self):
		frappe.db.rollback()
		super().tearDown()

	def deal(self, owner=OWNER):
		status = frappe.db.get_value("CRM Deal Status", {"type": "Open"}, "name") or frappe.db.get_value(
			"CRM Deal Status", {}, "name"
		)
		deal = frappe.get_doc(
			{
				"doctype": "CRM Deal",
				"status": status,
				"deal_owner": owner,
				"expected_deal_value": 100,
				"expected_closure_date": add_to_date(nowdate(), days=30),
			}
		)
		deal.flags.ignore_permissions = True
		deal.insert()
		return deal.name

	def todo(self, deal, user, doctype="CRM Deal"):
		return frappe.db.get_value(
			"ToDo", {"reference_type": doctype, "reference_name": deal, "allocated_to": user}
		)

	def test_owner_todo_names_the_deal_in_shop_words(self):
		deal = self.deal()
		title = frappe.db.get_value("CRM Deal", deal, "deal_name")
		description = strip_html(frappe.db.get_value("ToDo", self.todo(deal, OWNER), "description"))
		label = f"{title} ({deal})" if title and title != deal else deal
		self.assertEqual(description, _("Deal: {0}").format(label))
		self.assertNotIn("CRM Deal", description)

	def test_owner_todo_names_the_lead_in_shop_words(self):
		status = frappe.db.get_value("CRM Lead Status", {"type": "Open"}, "name") or frappe.db.get_value(
			"CRM Lead Status", {}, "name"
		)
		lead = frappe.get_doc(
			{
				"doctype": "CRM Lead",
				"first_name": f"Laura {uuid4().hex[:6]}",
				"status": status,
				"lead_owner": OWNER,
			}
		)
		lead.flags.ignore_permissions = True
		lead.insert()
		todo = self.todo(lead.name, OWNER, "CRM Lead")
		description = strip_html(frappe.db.get_value("ToDo", todo, "description"))
		self.assertEqual(description, _("Lead: {0}").format(f"{lead.lead_name} ({lead.name})"))
		self.assertNotIn("CRM Lead", description)
		self.assertEqual(frappe.db.get_value("ToDo", todo, FIELD), 1)

	def test_owner_assignment_is_marked_and_manual_assignment_is_not(self):
		deal = self.deal()
		self.assertEqual(frappe.db.get_value("ToDo", self.todo(deal, OWNER), FIELD), 1)
		assign_add({"assign_to": [HELPER], "doctype": "CRM Deal", "name": deal, "description": "Visitar"})
		self.assertEqual(frappe.db.get_value("ToDo", self.todo(deal, HELPER), FIELD), 0)
		self.assertFalse(frappe.flags.crm_owner_assignment)

	def test_legacy_backfill_marks_only_default_owner_rows(self):
		deal = self.deal()
		automatic = self.todo(deal, OWNER)
		# A row from before the marker existed, with Frappe's default text.
		frappe.db.set_value(
			"ToDo",
			automatic,
			{FIELD: 0, "description": f"Assignment for CRM Deal {deal}"},
			update_modified=False,
		)
		personal = frappe.get_doc(
			{
				"doctype": "ToDo",
				"description": f"Llamar al dueño {uuid4().hex[:6]}",
				"allocated_to": OWNER,
				"reference_type": "CRM Deal",
				"reference_name": deal,
			}
		).insert(ignore_permissions=True)
		other = frappe.get_doc(
			{
				"doctype": "ToDo",
				"description": f"Assignment for CRM Deal {deal}",
				"allocated_to": HELPER,
				"reference_type": "CRM Deal",
				"reference_name": deal,
			}
		).insert(ignore_permissions=True)
		# Inserting the helper row made CRM move ownership; restore the original owner.
		frappe.db.set_value("CRM Deal", deal, "deal_owner", OWNER, update_modified=False)
		backfill()
		self.assertEqual(frappe.db.get_value("ToDo", automatic, FIELD), 1)
		self.assertEqual(frappe.db.get_value("ToDo", personal.name, FIELD), 0)
		self.assertEqual(frappe.db.get_value("ToDo", other.name, FIELD), 0)
