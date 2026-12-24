"""A site built after the provenance patch still gets its WhatsApp Message fields."""

import json
import os
import time
from contextlib import contextmanager, suppress
from unittest import TestCase, mock
from unittest.mock import MagicMock, patch

import frappe
from frappe.tests import IntegrationTestCase
from werkzeug.test import EnvironBuilder
from werkzeug.wrappers import Request

from crm import shell_dictionary
from crm.api.session import get_sender_emails
from crm.api.whatsapp import after_app_install
from crm.demo.api import create_demo_data
from crm.extends.notification_log import before_insert, get_crm_route
from crm.install import add_invoice_deal_indexes
from crm.patches.v1_0.create_message_provenance_fields import ensure_fields
from crm.pipeline.queries import stages
from crm.pipeline.services import shop_sales, stage_backfill
from crm.pipeline.services.configuration import LEGACY_PIPELINE
from crm.utils.doctypes import doctype_exists
from crm.www.crm import _translations_queries, _translations_version, get_boot, translations

FIELDS = ("doco_sent_by_type", "doco_actor_user", "doco_automation_source", "doco_bot", "doco_bot_step")


class TestMessageProvenanceInstall(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		if "frappe_whatsapp" not in frappe.get_installed_apps():
			self.skipTest("needs frappe_whatsapp")

	def present(self):
		frappe.clear_cache(doctype="WhatsApp Message")
		meta = frappe.get_meta("WhatsApp Message")
		return {f for f in FIELDS if meta.has_field(f) and frappe.db.has_column("WhatsApp Message", f)}

	def test_the_fields_exist_after_the_connector_is_installed(self):
		after_app_install("frappe_whatsapp")
		self.assertEqual(self.present(), set(FIELDS))
		# The report that read the missing column runs.
		frappe.db.sql("SELECT o.doco_actor_user FROM `tabWhatsApp Message` o LIMIT 1")

	def test_creating_them_again_changes_nothing(self):
		self.assertTrue(ensure_fields())
		self.assertTrue(ensure_fields())
		self.assertEqual(self.present(), set(FIELDS))
		self.assertEqual(
			frappe.db.count("Custom Field", {"dt": "WhatsApp Message", "fieldname": ["in", list(FIELDS)]}),
			len(FIELDS),
		)


class TestDemoData(IntegrationTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		from crm.demo.api import clear_demo_data

		clear_demo_data()

	def _check_demo_records_exist(self, doctype, record_names):
		"""Helper method to check if specific demo records exist"""
		if not record_names:
			return False
		for name in record_names:
			if frappe.db.exists(doctype, name):
				return True
		return False

	def test_demo_data_lifecycle(self):
		from crm.demo.api import clear_demo_data, create_demo_data
		from crm.demo.users import DEMO_USERS

		DEMO_STATE_KEY = "crm_demo_data_created"
		DEMO_LEADS_KEY = "crm_demo_leads"
		DEMO_NOTES_KEY = "crm_demo_notes"
		DEMO_TASKS_KEY = "crm_demo_tasks"
		DEMO_CALL_LOGS_KEY = "crm_demo_call_logs"
		DEMO_ACTIVITIES_KEY = "crm_demo_activities"
		DEMO_DEALS_KEY = "crm_demo_deals"

		# 1. Before creation: nothing should exist
		for user in DEMO_USERS:
			self.assertFalse(frappe.db.exists("User", user["email"]))

		# Check that demo data defaults are not set
		self.assertIsNone(frappe.db.get_default(DEMO_LEADS_KEY))
		self.assertIsNone(frappe.db.get_default(DEMO_NOTES_KEY))
		self.assertIsNone(frappe.db.get_default(DEMO_TASKS_KEY))
		self.assertIsNone(frappe.db.get_default(DEMO_CALL_LOGS_KEY))
		self.assertIsNone(frappe.db.get_default(DEMO_DEALS_KEY))

		# 2. Create demo data
		create_demo_data()

		# Users
		for user in DEMO_USERS:
			doc = frappe.get_doc("User", user["email"])
			self.assertIsNotNone(doc)
			self.assertEqual(doc.user_image, user["avatar"])
			self.assertTrue(doc.enabled)
			self.assertEqual(doc.first_name, user["first_name"])
			self.assertEqual(doc.last_name, user["last_name"])

		# Leads - check that demo leads were created
		demo_lead_names = json.loads(frappe.db.get_default(DEMO_LEADS_KEY) or "[]")
		self.assertEqual(len(demo_lead_names), 12)
		for lead_name in demo_lead_names:
			lead = frappe.get_doc("CRM Lead", lead_name)
			self.assertTrue(lead.first_name)
			self.assertTrue(lead.organization)

		# Notes, Tasks, Call Logs, Activities, Deals - check that demo data was created
		demo_note_names = json.loads(frappe.db.get_default(DEMO_NOTES_KEY) or "[]")
		demo_task_names = json.loads(frappe.db.get_default(DEMO_TASKS_KEY) or "[]")
		demo_call_log_names = json.loads(frappe.db.get_default(DEMO_CALL_LOGS_KEY) or "[]")
		demo_deal_data = json.loads(frappe.db.get_default(DEMO_DEALS_KEY) or "{}")

		self.assertGreater(len(demo_note_names), 0)
		self.assertGreater(len(demo_task_names), 0)
		self.assertGreater(len(demo_call_log_names), 0)
		if isinstance(demo_deal_data, dict):
			self.assertGreater(len(demo_deal_data.get("deals", [])), 0)

		# Avatars exist
		avatar_dir = os.path.abspath(
			os.path.join(os.path.dirname(__file__), "..", "..", "crm", "public", "images", "demo")
		)
		for user in DEMO_USERS:
			filename = user["avatar"].split("/")[-1]
			path = os.path.join(avatar_dir, filename)
			self.assertTrue(os.path.exists(path), f"Missing avatar: {path}")

		# Site defaults set
		self.assertEqual(frappe.db.get_default(DEMO_STATE_KEY), "1")
		self.assertTrue(frappe.db.get_default(DEMO_LEADS_KEY))
		self.assertTrue(frappe.db.get_default(DEMO_NOTES_KEY))
		self.assertTrue(frappe.db.get_default(DEMO_TASKS_KEY))
		self.assertTrue(frappe.db.get_default(DEMO_CALL_LOGS_KEY))
		self.assertTrue(frappe.db.get_default(DEMO_ACTIVITIES_KEY))
		self.assertTrue(frappe.db.get_default(DEMO_DEALS_KEY))

		# 3. Capture demo record names before clearing
		lead_names = json.loads(frappe.db.get_default(DEMO_LEADS_KEY) or "[]")
		note_names = json.loads(frappe.db.get_default(DEMO_NOTES_KEY) or "[]")
		task_names = json.loads(frappe.db.get_default(DEMO_TASKS_KEY) or "[]")
		call_log_names = json.loads(frappe.db.get_default(DEMO_CALL_LOGS_KEY) or "[]")
		deal_data = json.loads(frappe.db.get_default(DEMO_DEALS_KEY) or "{}")

		# Clear demo data
		clear_demo_data()

		# All demo data should be gone - check using the tracked record names

		# Users should be deleted
		for user in DEMO_USERS:
			self.assertFalse(frappe.db.exists("User", user["email"]))

		# Demo records should not exist
		self.assertFalse(self._check_demo_records_exist("CRM Lead", lead_names))
		self.assertFalse(self._check_demo_records_exist("FCRM Note", note_names))
		self.assertFalse(self._check_demo_records_exist("CRM Task", task_names))
		self.assertFalse(self._check_demo_records_exist("CRM Call Log", call_log_names))
		if isinstance(deal_data, dict) and deal_data.get("deals"):
			self.assertFalse(self._check_demo_records_exist("CRM Deal", deal_data.get("deals", [])))

		# Site defaults cleared
		self.assertIsNone(frappe.db.get_default(DEMO_STATE_KEY))
		self.assertIsNone(frappe.db.get_default(DEMO_LEADS_KEY))
		self.assertIsNone(frappe.db.get_default(DEMO_NOTES_KEY))
		self.assertIsNone(frappe.db.get_default(DEMO_TASKS_KEY))
		self.assertIsNone(frappe.db.get_default(DEMO_CALL_LOGS_KEY))
		self.assertIsNone(frappe.db.get_default(DEMO_ACTIVITIES_KEY))
		self.assertIsNone(frappe.db.get_default(DEMO_DEALS_KEY))


class DemoProvisioningGuardTests(TestCase):
	def test_explicit_empty_tenant_exits_before_reading_or_creating_demo_state(self):
		for value in (0, False, "0", "false", ""):
			with self.subTest(value=value), patch.object(frappe, "db", new=MagicMock()) as db:
				create_demo_data({"setup_demo": value, "currency": "MXN"})
				db.get_default.assert_not_called()
				db.set_default.assert_not_called()

	def test_explicit_demo_and_legacy_calls_keep_the_existing_idempotence_path(self):
		for args in (None, {}, {"setup_demo": 1}, {"setup_demo": "1"}):
			with self.subTest(args=args), patch.object(frappe, "db", new=MagicMock()) as db:
				db.get_default.return_value = "1"
				create_demo_data(args)
				db.get_default.assert_called_once_with("crm_demo_data_created")
				db.set_default.assert_not_called()


REPAIR_STAGES = {
	"Approved": "Open",
	"Picked Up": "Won",
	"Declined": "Lost",
	"Warranty Repair": "Open",
	"New Lead": "Open",
}


class TestStageBackfill(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		if not frappe.db.exists("CRM Pipeline", LEGACY_PIPELINE):
			self.skipTest("the compatibility pipeline is not on this site")
		for name, kind in REPAIR_STAGES.items():
			if not frappe.db.exists("CRM Deal Status", name):
				frappe.get_doc({"doctype": "CRM Deal Status", "deal_status": name, "type": kind}).insert()
		shop_sales.ensure()

	def legacy_deal(self, status, **values):
		doc = frappe.get_doc(
			{
				"doctype": "CRM Deal",
				"pipeline": LEGACY_PIPELINE,
				"status": "New Lead",
				"deal_owner": "Administrator",
				"expected_deal_value": 100,
				"expected_closure_date": "2040-02-10",
			}
		).insert()
		doc.reload()
		doc.db_set({"status": status, "modified": "2040-02-11 10:00:00", **values}, update_modified=False)
		return doc.name

	def test_preview_writes_nothing_and_apply_moves_with_history(self):
		names = {
			"approved": self.legacy_deal("Approved"),
			"won": self.legacy_deal("Picked Up", closed_date=None, deal_value=800),
			"declined": self.legacy_deal("Declined", lost_reason=None),
			"warranty": self.legacy_deal("Warranty Repair"),
		}
		report = stage_backfill.preview(names=list(names.values()))
		self.assertEqual(report["deals"], 4)
		self.assertEqual(report["to_stage"]["Negociación"], 1)
		self.assertEqual(report["to_stage"]["Ganado"], 1)
		self.assertEqual(report["to_stage"]["Perdido"], 1)
		self.assertEqual(report["to_stage"]["Contactado"], 1)
		self.assertEqual(frappe.db.get_value("CRM Deal", names["approved"], "pipeline"), LEGACY_PIPELINE)

		result = stage_backfill.apply(names=list(names.values()), commit=False)
		self.assertEqual(result["moved"], 4)
		rows = {
			key: frappe.db.get_value(
				"CRM Deal",
				name,
				["pipeline", "status", "lost_reason", "closed_date", "probability", "modified"],
				as_dict=True,
			)
			for key, name in names.items()
		}
		self.assertTrue(all(row.pipeline == shop_sales.SHOP_SALES_PIPELINE for row in rows.values()))
		self.assertEqual(rows["approved"].status, "Negociación")
		self.assertEqual(rows["approved"].probability, 75)
		self.assertEqual(rows["won"].status, "Ganado")
		self.assertEqual(str(rows["won"].closed_date), "2040-02-11")
		self.assertEqual(rows["declined"].status, "Perdido")
		self.assertEqual(rows["declined"].lost_reason, shop_sales.QUOTE_DECLINED_REASON)
		self.assertEqual(rows["warranty"].status, "Contactado")
		# Lists keep their order: nobody's "last updated" moved.
		self.assertEqual(str(rows["approved"].modified), "2040-02-11 10:00:00")
		# The stage history shows where the deal came from.
		log = frappe.get_all(
			"CRM Status Change Log",
			filters={"parent": names["approved"], "parenttype": "CRM Deal"},
			fields=["from", "to"],
			order_by="idx asc",
		)
		self.assertIn({"from": "Approved", "to": "Negociación"}, [dict(row) for row in log])
		self.assertEqual(log[-1]["from"], "Negociación")
		self.assertFalse(log[-1]["to"])
		# The moved deal is a valid sales-pipeline record: a normal save passes.
		doc = frappe.get_doc("CRM Deal", names["approved"])
		doc.status = "Cotizado"
		doc.save()
		# Idempotent: nothing left to move.
		self.assertEqual(stage_backfill.apply(names=list(names.values()), commit=False)["moved"], 0)

	def test_unknown_stage_falls_back_on_its_outcome_type(self):
		frappe.get_doc(
			{"doctype": "CRM Deal Status", "deal_status": "Odd Lost Stage", "type": "Lost"}
		).insert()
		name = self.legacy_deal("Odd Lost Stage", lost_reason="Other", lost_notes="x")
		move = stage_backfill.plan(names=[name])[0]
		self.assertEqual(move.to_status, "Perdido")
		self.assertEqual(move.note, "mapped by its outcome type")
		self.assertFalse(move.blocked)


@contextmanager
def doctype_reads():
	"""Counts the tabDocType reads issued inside the block."""
	seen = []
	original = frappe.db.sql

	def counting(query, *args, **kwargs):
		if "`tabDocType`" in str(query):
			seen.append(query)
		return original(query, *args, **kwargs)

	frappe.db.sql = counting
	try:
		yield seen
	finally:
		frappe.db.sql = original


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


class DoctypeExistsTests(IntegrationTestCase):
	NAMES = ("User", "ToDo", "Company", "No Such DocType F19")

	def test_same_answer_as_frappe(self):
		for name in self.NAMES:
			self.assertEqual(doctype_exists(name), bool(frappe.db.exists("DocType", name)), name)
		self.assertFalse(doctype_exists("No Such DocType F19"))
		self.assertTrue(doctype_exists("User"))

	def test_one_read_per_transaction_for_every_name(self):
		frappe.db.rollback()
		with doctype_reads() as seen:
			for _ in range(20):
				for name in self.NAMES:
					doctype_exists(name)
		self.assertEqual(len(seen), 1)

	def test_rollback_forgets(self):
		doctype_exists("User")
		frappe.db.rollback()
		with doctype_reads() as seen:
			self.assertTrue(doctype_exists("User"))
		self.assertEqual(len(seen), 1)


class DoctypeInstallRemoveTests(IntegrationTestCase):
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
		with doctype_reads() as seen:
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
		with doctype_reads() as seen:
			self.assertTrue(doctype_exists(self.name))
		self.assertEqual(seen, [], "the installed answer is cached")
		frappe.delete_doc("DocType", self.name, ignore_permissions=True)
		self.assertFalse(doctype_exists(self.name))
		frappe.db.rollback()
		self.assertFalse(frappe.db.exists("DocType", self.name), "the removal did not commit")


INVOICE_DOCTYPES = ("Sales Invoice", "POS Invoice")

DEAL_INDEX = "crm_deal_docstatus_index"


def linked_invoice_doctypes():
	return [
		doctype
		for doctype in INVOICE_DOCTYPES
		if frappe.db.table_exists(doctype) and frappe.db.has_column(doctype, "crm_deal")
	]


def indexes_with_columns(doctype, columns):
	by_index = {}
	for row in sorted(
		frappe.db.sql(f"SHOW INDEX FROM `tab{doctype}`", as_dict=True),
		key=lambda r: (r.Key_name, r.Seq_in_index),
	):
		by_index.setdefault(row.Key_name, []).append(row.Column_name)
	return sorted(name for name, cols in by_index.items() if cols == columns)


def explain(read, marker):
	"""EXPLAIN rows of every statement the read sends whose text contains `marker`."""
	seen = []
	real_sql = frappe.db.sql

	def spy(query, values=(), *args, **kwargs):
		if marker in str(query):
			seen.append((str(query), values))
		return real_sql(query, values, *args, **kwargs)

	with mock.patch.object(frappe.db, "sql", side_effect=spy):
		read()
	return [row for query, values in seen for row in real_sql(f"EXPLAIN {query}", values, as_dict=True)]


class TestInvoiceDealIndexes(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		add_invoice_deal_indexes()

	def test_migrate_adds_the_deal_index_once(self):
		doctypes = linked_invoice_doctypes()
		if not doctypes:
			self.skipTest("ERP invoices are not linked to deals on this site")
		self.addCleanup(add_invoice_deal_indexes)
		for doctype in doctypes:
			frappe.db.sql_ddl(f"ALTER TABLE `tab{doctype}` DROP INDEX IF EXISTS `{DEAL_INDEX}`")
		add_invoice_deal_indexes()
		add_invoice_deal_indexes()
		for doctype in doctypes:
			self.assertEqual(indexes_with_columns(doctype, ["crm_deal", "docstatus"]), [DEAL_INDEX], doctype)

	def test_a_page_reads_only_the_invoices_of_its_deals(self):
		doctypes = linked_invoice_doctypes()
		if not doctypes:
			self.skipTest("ERP invoices are not linked to deals on this site")
		company = frappe.db.get_value("Company", {}, ["name", "default_currency"], as_dict=True)
		if not company:
			self.skipTest("No company on this site")
		key = frappe.generate_hash(length=8)
		page_deal, other_deal = f"CRM-DEAL-PAGE-{key}", f"CRM-DEAL-OTHER-{key}"
		for doctype in doctypes:
			for crm_deal in (page_deal, other_deal):
				name = f"{crm_deal}-{doctype}"
				frappe.get_doc(
					{
						"doctype": doctype,
						"name": name,
						"company": company.name,
						"currency": company.default_currency,
						"party_account_currency": company.default_currency,
						"conversion_rate": 1,
						"crm_deal": crm_deal,
						"docstatus": 1,
						"base_grand_total": 100,
						"grand_total": 100,
						"outstanding_amount": 0,
						"customer": "_deal_index",
					}
				).db_insert()
				self.addCleanup(frappe.db.delete, doctype, {"name": name})

		def deals_read(deals):
			erp = stages._erp_amounts_table(company.default_currency, deals)
			rows = frappe.db.sql(frappe.qb.from_(erp).select(erp.deal).get_sql())
			return {deal for (deal,) in rows} & {page_deal, other_deal}

		self.assertEqual(deals_read(None), {page_deal, other_deal})
		self.assertEqual(deals_read([page_deal]), {page_deal})

	def test_per_deal_amounts_can_read_invoices_by_deal(self):
		doctypes = linked_invoice_doctypes()
		if not doctypes:
			self.skipTest("ERP invoices are not linked to deals on this site")
		erp = stages._erp_amounts_table(stages._base_currency(), ["CRM-DEAL-INDEX-TEST"])
		self.assertIsNotNone(erp)
		rows = frappe.db.sql(f"EXPLAIN {frappe.qb.from_(erp).select(erp.deal).get_sql()}", as_dict=True)
		for doctype in doctypes:
			invoice_rows = [row for row in rows if row.table == f"tab{doctype}"]
			self.assertTrue(invoice_rows, doctype)
			for row in invoice_rows:
				self.assertIn(DEAL_INDEX, (row.possible_keys or "").split(","), doctype)

	def test_contact_lookups_can_use_the_contact_index(self):
		self.assertTrue(frappe.get_meta("CRM Contacts").get_field("contact").search_index)
		rows = explain(
			lambda: frappe.get_all(
				"CRM Contacts", filters={"contact": "_none", "is_primary": 1}, fields=["parent"]
			),
			"tabCRM Contacts",
		)
		index = frappe.db.get_column_index("tabCRM Contacts", "contact", unique=False)
		self.assertTrue(index)
		self.assertIn(index.Key_name, (rows[0].possible_keys or "").split(","))


class TestNotificationLogLink(IntegrationTestCase):
	def test_get_crm_route_lead(self):
		self.assertEqual(get_crm_route("CRM Lead", "CRM-LEAD-0001"), "/crm/leads/CRM-LEAD-0001")

	def test_get_crm_route_deal(self):
		self.assertEqual(get_crm_route("CRM Deal", "CRM-DEAL-0001"), "/crm/deals/CRM-DEAL-0001")

	def test_get_crm_route_non_crm_doctype(self):
		"""Non-CRM documents get no CRM route (email keeps the Desk fallback)."""
		self.assertIsNone(get_crm_route("ToDo", "abc123"))

	def test_get_crm_route_missing_name(self):
		self.assertIsNone(get_crm_route("CRM Lead", None))

	def test_get_crm_route_task_links_to_parent(self):
		"""Tasks have no standalone page; link to the parent Lead/Deal Tasks tab."""
		parent = frappe._dict(reference_doctype="CRM Deal", reference_docname="CRM-DEAL-0009")
		with patch("frappe.db.get_value", return_value=parent):
			self.assertEqual(get_crm_route("CRM Task", "task-1"), "/crm/deals/CRM-DEAL-0009#tasks")

	def test_get_crm_route_task_without_parent(self):
		with patch("frappe.db.get_value", return_value=None):
			self.assertIsNone(get_crm_route("CRM Task", "task-orphan"))

	def test_before_insert_sets_crm_link(self):
		doc = frappe._dict(link=None, document_type="CRM Lead", document_name="CRM-LEAD-0002")
		before_insert(doc)
		self.assertEqual(doc.link, frappe.utils.get_url("/crm/leads/CRM-LEAD-0002"))

	def test_before_insert_preserves_existing_link(self):
		doc = frappe._dict(link="/custom/link", document_type="CRM Lead", document_name="CRM-LEAD-0003")
		before_insert(doc)
		self.assertEqual(doc.link, "/custom/link")

	def test_before_insert_ignores_non_crm_doc(self):
		doc = frappe._dict(link=None, document_type="ToDo", document_name="abc")
		before_insert(doc)
		self.assertIsNone(doc.link)

	def test_before_insert_is_type_agnostic(self):
		"""Covers assign AND unassign: both emit type='Assignment' logs, but the link is set purely from the CRM document_type, so any notification type is handled."""
		for notification_type in ("Assignment", "Share", "Default", None):
			doc = frappe._dict(
				link=None,
				type=notification_type,
				document_type="CRM Deal",
				document_name="CRM-DEAL-0004",
			)
			before_insert(doc)
			self.assertEqual(doc.link, frappe.utils.get_url("/crm/deals/CRM-DEAL-0004"))


class TestSenderEmails(IntegrationTestCase):
	def setUp(self):
		self.previous_user = frappe.session.user
		self.point = "sender_emails_" + frappe.generate_hash(length=8)
		frappe.db.savepoint(self.point)
		self.addCleanup(self.restore)

	def restore(self):
		frappe.set_user(self.previous_user)
		frappe.db.rollback(save_point=self.point)

	def row(self, parent, account, email, idx):
		frappe.get_doc(
			{
				"doctype": "User Email",
				"parent": parent,
				"parenttype": "User",
				"parentfield": "user_emails",
				"email_account": account,
				"email_id": email,
				"idx": idx,
			}
		).db_insert()

	def test_own_rows_in_their_order_and_nothing_else(self):
		frappe.set_user("Administrator")
		self.row("Administrator", "Ventas", "ventas@sender.example", 2)
		self.row("Administrator", "Taller", "taller@sender.example", 1)
		self.row("Guest", "Otra", "otra@sender.example", 1)

		rows = [r for r in get_sender_emails() if r.email_id.endswith("@sender.example")]

		self.assertEqual(
			[(r.email_account, r.email_id) for r in rows],
			[("Taller", "taller@sender.example"), ("Ventas", "ventas@sender.example")],
		)
		self.assertEqual(set(rows[0]), {"email_account", "email_id"})


FULL = ("full", None)


def _request(headers: dict | None = None) -> Request:
	return Request(EnvironBuilder(headers=headers or {}).get_environ())


def _build_now(method, **kwargs):
	# The build is a background job; run it in place.
	shell_dictionary.build(kwargs["lang"], kwargs["field"])


class TestTranslationsScript(IntegrationTestCase):
	def setUp(self):
		# The hash and the queued-build markers next to it.
		frappe.cache.delete_keys(shell_dictionary.CACHE_KEY)
		frappe.local.cache.pop(frappe.cache.make_key(shell_dictionary.CACHE_KEY), None)
		# And the site store the build writes next to the cache, with its meta-change mark.
		for name in shell_dictionary._stored_files():
			os.remove(name)
		with suppress(FileNotFoundError):
			os.remove(shell_dictionary._changed_path())
		# The site's real build output lists no first part here unless a test names one.
		first = patch("crm.shell_dictionary.build_first_literals", return_value=None)
		first.start()
		self.addCleanup(first.stop)

	def patched(self, messages, listing=FULL, user_translations=None, enqueue=_build_now):
		return (
			patch("crm.shell_dictionary._dictionary", return_value=messages),
			patch("crm.shell_dictionary.build_literals", return_value=listing),
			patch("crm.shell_dictionary.get_user_translations", return_value=user_translations or {}),
			patch("frappe.enqueue", side_effect=enqueue),
		)

	def serve(self, messages, v=None, headers=None, part=None, **kwargs):
		a, b, c, d = self.patched(messages, **kwargs)
		with a, b, c, d, patch("frappe.request", _request(headers)):
			return translations(v, part)

	def run_queued(self, job, messages, **kwargs):
		# The worker runs the queued job later, with the same dictionary and build.
		a, b, c, d = self.patched(messages, **kwargs)
		with a, b, c, d:
			shell_dictionary.build(job["lang"], job["field"])

	def page_version(self, messages, **kwargs):
		a, b, c, d = self.patched(messages, **kwargs)
		with a, b, c, d:
			return _translations_version()

	def test_boot_no_longer_inlines_the_dictionary(self):
		# get_boot asks for a CSRF token, which needs a request session that a unit test does not have.
		with patch("frappe.sessions.get_csrf_token", return_value="token"):
			self.assertNotIn("translated_messages", get_boot())

	def test_without_a_build_listing_the_whole_dictionary_is_served_as_javascript(self):
		self.serve({"Ventas": "Sales", "Año": "Year"})
		response = self.serve({"Ventas": "Sales", "Año": "Year"})
		self.assertEqual(response.mimetype, "application/javascript")
		self.assertEqual(response.headers["Cache-Control"], "private, no-cache")
		# Compact JSON with sorted keys (the same dictionary always hashes to the same version),
		# non-ASCII characters kept as UTF-8 rather than \u escapes.
		self.assertEqual(
			response.get_data(as_text=True),
			'window.translated_messages = JSON.parse(\'{"Año":"Year","Ventas":"Sales"}\');',
		)

	def test_only_the_keys_the_build_uses_are_served_with_their_values_unchanged(self):
		dictionary = {
			"Save": "Guardar",
			"Open": "Abrir",
			"Compras": "Compras",
			"Open:Compras": "Abrir pedido",
			"Open:Unused": "Otro",
			"Unused": "Sin uso",
		}
		listing = ("abc", frozenset({"Save", "Open", "Compras", "x"}))
		with patch("crm.shell_dictionary.runtime_keys", return_value=set()):
			# The first request queues the build and gets the whole dictionary meanwhile.
			self.assertIn("Sin uso", self.serve(dictionary, listing=listing).get_data(as_text=True))
			response = self.serve(dictionary, listing=listing)
		self.assertEqual(
			response.get_data(as_text=True),
			'window.translated_messages = JSON.parse(\'{"Compras":"Compras","Open":"Abrir",'
			'"Open:Compras":"Abrir pedido","Save":"Guardar"}\');',
		)

	def test_the_literal_carries_quotes_apostrophes_and_backslashes_back_to_the_same_dictionary(self):
		messages = {'It\'s "quoted" \\ ok': 'Es "citado" \\ bien\nlínea', "Año": "Year"}
		body = self.serve(messages).get_data(as_text=True)
		prefix, suffix = "window.translated_messages = JSON.parse('", "');"
		self.assertTrue(body.startswith(prefix) and body.endswith(suffix), body[:80])
		literal = body[len(prefix) : -len(suffix)]
		# What the engine's string literal evaluates to, then what JSON.parse reads from it.
		text = literal.replace("\\'", "'").replace("\\\\", "\\")
		self.assertEqual(json.loads(text), messages)

	def test_runtime_keys_cover_doctypes_records_and_server_strings(self):
		if not frappe.db.exists("CRM Deal Status", "Won"):
			frappe.get_doc({"doctype": "CRM Deal Status", "deal_status": "Won"}).insert(
				ignore_permissions=True
			)
		named = {"CRM Deal", "CRM Deal Status"}
		keys = shell_dictionary.runtime_keys(frozenset(named))
		# Every DocType name but child tables', the labels and Select options of named DocTypes,
		# their records, and English the crm server code sends for __() (api/workload.py OPEN).
		self.assertIn("ToDo", keys)
		literals = shell_dictionary.python_literals(shell_dictionary.APP)
		targets = {target for name in named for target in shell_dictionary._targets(name)}
		child = next(
			name
			for name in frappe.get_all("DocType", filters={"istable": 1}, pluck="name", order_by="name")
			if name not in literals and name not in targets
		)
		self.assertNotIn(child, keys)
		meta = frappe.get_meta("CRM Deal")
		self.assertIn(meta.get_field("status").label, keys)
		self.assertIn("Won", keys)
		self.assertIn("On Hold", keys)
		# Field descriptions are shown as they are, so they are not shipped.
		described = [field.description for field in meta.fields if field.description]
		self.assertTrue(described, "CRM Deal has a field with a description")
		for description in described:
			self.assertNotIn(description, keys)
		# Records of a translated DocType no named DocType links to are not vocabulary here.
		linked = {field.options for name in named for field in frappe.get_meta(name).fields}
		self.assertNotIn("Country", linked | named)
		self.assertNotIn("Mexico", keys)

	def test_while_the_build_is_pending_the_page_gets_the_whole_dictionary_revalidating(self):
		queued = []
		messages = {"Ventas": "Sales"}
		self.assertEqual(self.page_version(messages, enqueue=lambda method, **kw: queued.append(kw)), "")
		response = self.serve(messages, v="", enqueue=lambda method, **kw: queued.append(kw))
		self.assertEqual(response.headers["Cache-Control"], "private, no-cache")
		self.assertIn('"Ventas":"Sales"', response.get_data(as_text=True))
		# Queued once, however many pages load before the job runs.
		self.assertEqual(len(queued), 1)

	def test_a_cache_clear_serves_the_built_set_from_the_site_store(self):
		messages = {"Ventas": "Sales", "Unused": "Not shipped"}
		listing = ("k1", frozenset({"Ventas"}))
		self.page_version(messages, listing=listing)
		v = self.page_version(messages, listing=listing)
		self.assertEqual(len(v), 16)
		# bench clear-cache after a deploy, or a Redis restart: the hash is gone, the file stays.
		frappe.cache.delete_value(shell_dictionary.CACHE_KEY)
		frappe.local.cache.pop(frappe.cache.make_key(shell_dictionary.CACHE_KEY), None)

		def never(method, **kwargs):
			self.fail("a stored set needs no build")

		self.assertEqual(self.page_version(messages, listing=listing, enqueue=never), v)
		response = self.serve(messages, v=v, listing=listing, enqueue=never)
		self.assertEqual(response.headers["Cache-Control"], "private, max-age=31536000, immutable")
		body = response.get_data(as_text=True)
		self.assertIn('"Ventas":"Sales"', body)
		self.assertNotIn("Not shipped", body)

	def test_a_meta_change_serves_the_stored_set_while_it_rebuilds(self):
		queued = []
		messages = {"Ventas": "Sales"}
		self.page_version(messages)
		v = self.page_version(messages)
		self.assertEqual(len(v), 16)
		self.assertTrue(shell_dictionary._stored_files())
		# A Custom Field saved by another app's after_migrate, after crm's rebuild.
		shell_dictionary.clear()
		self.assertTrue(shell_dictionary._stored_files())
		later = {"Ventas": "Revenue"}
		capture = lambda method, **kw: queued.append(kw)  # noqa: E731
		self.assertEqual(self.page_version(later, enqueue=capture), v)
		self.assertEqual(self.page_version(later, enqueue=capture), v)
		# The page's versioned URL is still the immutable set, never the whole dictionary.
		response = self.serve(later, v=v, enqueue=capture)
		self.assertEqual(response.headers["Cache-Control"], "private, max-age=31536000, immutable")
		self.assertIn('"Ventas":"Sales"', response.get_data(as_text=True))
		self.assertEqual(len(queued), 1)
		# The queued build replaces it.
		self.run_queued(queued[0], later)
		fresh = self.page_version(later)
		self.assertNotEqual(fresh, v)
		self.assertIn('"Ventas":"Revenue"', self.serve(later, v=fresh).get_data(as_text=True))

	def test_a_new_build_serves_the_last_set_of_its_language_while_it_builds(self):
		messages = {"Ventas": "Sales", "zz key of the new build": "New"}
		old = ("k1", frozenset({"Ventas"}))
		self.page_version(messages, listing=old)
		v = self.page_version(messages, listing=old)
		self.assertEqual(len(v), 16)
		# A deploy: the build names other keys, so the field is new and has no set yet.
		frappe.cache.delete_value(shell_dictionary.CACHE_KEY)
		frappe.local.cache.pop(frappe.cache.make_key(shell_dictionary.CACHE_KEY), None)
		queued = []
		new = ("k2", frozenset({"Ventas", "zz key of the new build"}))
		self.assertEqual(
			self.page_version(messages, listing=new, enqueue=lambda m, **kw: queued.append(kw)), v
		)
		self.assertEqual(len(queued), 1)
		self.run_queued(queued[0], messages, listing=new)
		built = self.page_version(messages, listing=new)
		self.assertNotEqual(built, v)
		body = self.serve(messages, v=built, listing=new).get_data(as_text=True)
		self.assertIn('"zz key of the new build":"New"', body)

	def test_another_language_never_borrows_a_set(self):
		self.page_version({"Ventas": "Sales"})
		self.assertTrue(self.page_version({"Ventas": "Sales"}))
		lang = frappe.local.lang
		frappe.local.lang = "fr" if lang != "fr" else "de"
		try:
			queued = []
			self.assertEqual(
				self.page_version({"Ventas": "Ventes"}, enqueue=lambda m, **kw: queued.append(kw)), ""
			)
			self.assertEqual(len(queued), 1)
		finally:
			frappe.local.lang = lang

	def test_each_language_keeps_its_two_newest_sets_and_old_names_go(self):
		folder = frappe.get_site_path(shell_dictionary.STORE_DIR)
		os.makedirs(folder, exist_ok=True)
		legacy = os.path.join(folder, "0" * 24 + ".json")
		with open(legacy, "w") as f:
			f.write("{}")
		lang = frappe.local.lang
		paths = []
		for n in range(3):
			field = f"{lang}|k{n}|fp"
			shell_dictionary._store(field, f"{n:016d}", b"window.translated_messages = {};", time.time())
			paths.append(shell_dictionary._store_path(field))
			# Distinct mtimes, newest last.
			os.utime(paths[-1], (time.time() + n, time.time() + n))
		other = f"{'fr' if lang != 'fr' else 'de'}|k0|fp"
		shell_dictionary._store(other, "f" * 16, b"window.translated_messages = {};", time.time())
		left = set(shell_dictionary._stored_files())
		self.assertNotIn(legacy, left)
		self.assertNotIn(paths[0], left)
		self.assertIn(paths[1], left)
		self.assertIn(paths[2], left)
		self.assertIn(shell_dictionary._store_path(other), left)

	def test_a_set_older_than_a_day_is_served_and_built_again(self):
		messages = {"Ventas": "Sales"}
		a, b, c, d = self.patched(messages)
		with a, b, c, d:
			field = shell_dictionary._field()
		old = time.time() - shell_dictionary.CACHE_SECONDS - 60
		shell_dictionary._store(field, "a" * 16, b"window.translated_messages = {};", old)
		queued = []
		self.assertEqual(self.page_version(messages, enqueue=lambda m, **kw: queued.append(kw)), "a" * 16)
		self.assertEqual(len(queued), 1)

	def test_a_set_older_than_the_compiled_words_is_served_and_built_again(self):
		messages = {"Ventas": "Sales"}
		a, b, c, d = self.patched(messages)
		with a, b, c, d:
			field = shell_dictionary._field()
		built = time.time() - 60
		shell_dictionary._store(field, "a" * 16, b"window.translated_messages = {};", built)
		for words, builds in ((built - 5, 0), (built + 5, 1)):
			frappe.cache.delete_keys(shell_dictionary.CACHE_KEY)
			frappe.local.cache.pop(frappe.cache.make_key(shell_dictionary.CACHE_KEY), None)
			queued = []
			with self.subTest(builds=builds), patch("crm.shell_dictionary._words_at", return_value=words):
				v = self.page_version(messages, enqueue=lambda m, **kw: queued.append(kw))
				self.assertEqual((v, len(queued)), ("a" * 16, builds))

	def test_crm_says_its_own_words_under_the_ones_people_saved(self):
		shared = {"Open": "Abierto", "Import": "Importación", "Late": "Tarde", "Open:Order": "Abierta"}
		own = {"Import": "Importar", "Late": "Atrasado"}
		with (
			patch("crm.shell_dictionary.get_all_translations", return_value=shared),
			patch("crm.shell_dictionary.get_translations_from_apps", return_value=own) as apps,
			patch(
				"crm.shell_dictionary.get_user_translations",
				side_effect=lambda code: {"Late": "Con retraso"} if code == "es" else {},
			),
		):
			said = shell_dictionary._dictionary("es")
		self.assertEqual(apps.call_args.args, ("es", ["crm"]))
		self.assertEqual(said, {**shared, "Import": "Importar", "Late": "Con retraso"})
		self.assertEqual(shared["Import"], "Importación", "Frappe's cached dictionary stays as it was")

	def test_a_dialects_words_stay_over_crms_words_of_its_parent_language(self):
		shared = {"High": "Alta", "Import": "Importación", "Late": "Tarde"}
		dialect = {"doco": {"High": "Alta"}, "crm": {"Late": "Con retraso"}}
		with (
			patch("crm.shell_dictionary.get_all_translations", return_value=shared),
			patch(
				"crm.shell_dictionary.get_translations_from_apps",
				return_value={"High": "Alto", "Import": "Importar"},
			) as own,
			patch("crm.shell_dictionary.frappe.get_installed_apps", return_value=["crm", "doco"]),
			patch(
				"crm.shell_dictionary.get_translations_from_csv",
				side_effect=lambda lang, app: dialect.get(app) if lang == "es-MX" else None,
			),
			patch("crm.shell_dictionary.get_translations_from_mo", return_value={}),
			patch("crm.shell_dictionary.get_user_translations", return_value={}),
		):
			said = shell_dictionary._dictionary("es-MX")
		self.assertEqual(own.call_args.args, ("es", ["crm"]))
		self.assertEqual(said, {"High": "Alta", "Import": "Importar", "Late": "Con retraso"})

	def test_a_meta_change_during_the_build_keeps_the_set_but_builds_again(self):
		messages = {"Ventas": "Sales"}
		a, b, c, d = self.patched(messages)

		def change_meta_midway(lang, strict=False):
			shell_dictionary.clear()
			return messages

		with a, b, c, d, patch("crm.shell_dictionary._dictionary", side_effect=change_meta_midway):
			field = shell_dictionary._field()
			shell_dictionary.build(frappe.local.lang, field)
		self.assertIsNone(frappe.cache.hget(shell_dictionary.CACHE_KEY, "v|" + field))
		queued = []
		v = self.page_version(messages, enqueue=lambda m, **kw: queued.append(kw))
		self.assertEqual(len(v), 16)
		self.assertEqual(len(queued), 1)

	def test_the_versioned_url_is_immutable_and_any_other_revalidates(self):
		messages = {"Ventas": "Sales"}
		self.page_version(messages)
		v = self.page_version(messages)
		self.assertEqual(len(v), 16)
		fresh = self.serve(messages, v=v)
		self.assertEqual(fresh.status_code, 200)
		self.assertEqual(fresh.headers["Cache-Control"], "private, max-age=31536000, immutable")
		etag = self.serve(messages, v="0000000000000000").get_etag()[0]
		stale = self.serve(messages, v="0000000000000000", headers={"If-None-Match": f'"{etag}"'})
		self.assertEqual(stale.status_code, 304)
		self.assertEqual(stale.headers["Cache-Control"], "private, no-cache")

	def test_a_translation_edit_changes_the_version_and_content(self):
		self.page_version({"Ventas": "Sales"})
		first = self.page_version({"Ventas": "Sales"})
		edited = {"Ventas": "Revenue"}
		self.page_version(edited, user_translations=edited)
		second = self.page_version(edited, user_translations=edited)
		self.assertNotEqual(first, second)
		response = self.serve(edited, v=second, user_translations=edited)
		self.assertIn("Revenue", response.get_data(as_text=True))

	def test_the_page_still_renders_when_the_version_fails(self):
		with patch("crm.shell_dictionary.version", side_effect=RuntimeError("redis down")):
			self.assertEqual(_translations_version(), "")

	def test_a_failed_dictionary_load_is_not_cached_and_the_next_page_load_retries(self):
		queued = []

		def build_now(method, **kwargs):
			queued.append(kwargs)
			_build_now(method, **kwargs)

		listing = ("abc", frozenset({"Ventas"}))
		with (
			patch("crm.shell_dictionary.get_all_translations", side_effect=RuntimeError("redis blip")),
			patch("crm.shell_dictionary.build_literals", return_value=listing),
			patch("crm.shell_dictionary.get_user_translations", return_value={}),
			patch("frappe.enqueue", side_effect=build_now),
			patch("frappe.log_error"),
		):
			self.assertEqual(_translations_version(), "")
			field = shell_dictionary._field()
			self.assertIsNone(frappe.cache.hget(shell_dictionary.CACHE_KEY, "v|" + field))
			self.assertIsNone(frappe.cache.hget(shell_dictionary.CACHE_KEY, "p|" + field))
			self.assertEqual(_translations_version(), "")
		self.assertEqual(len(queued), 2)
		# Once the dictionary loads again, the next build ships it.
		self.page_version({"Ventas": "Sales"}, listing=listing)
		self.assertEqual(len(self.page_version({"Ventas": "Sales"}, listing=listing)), 16)

	def test_the_queued_marker_expires_and_a_failed_enqueue_clears_it(self):
		queued = []
		messages = {"Ventas": "Sales"}
		self.page_version(messages, enqueue=lambda method, **kw: queued.append(kw))
		marker = shell_dictionary._queued_key(queued[0]["field"])
		self.assertTrue(0 < frappe.cache.ttl(marker) <= shell_dictionary.QUEUED_SECONDS)
		self.page_version(messages, enqueue=lambda method, **kw: queued.append(kw))
		self.assertEqual(len(queued), 1)
		# A job that never ran (the worker was killed): the marker lapses and the build is queued again.
		frappe.cache.delete(marker)
		self.page_version(messages, enqueue=lambda method, **kw: queued.append(kw))
		self.assertEqual(len(queued), 2)

		frappe.cache.delete(marker)
		with patch("frappe.log_error") as log_error:
			self.assertEqual(self.page_version(messages, enqueue=RuntimeError("rq redis down")), "")
		log_error.assert_called_once()
		self.assertFalse(frappe.cache.exists(marker))
		self.page_version(messages, enqueue=lambda method, **kw: queued.append(kw))
		self.assertEqual(len(queued), 3)

	def test_runtime_keys_cover_the_doctypes_a_named_doctype_links_to(self):
		# CRM Deal.territory links to CRM Territory, which the build does not name; its labels open
		# in the "create new" dialog (CreateDocumentModal renders __(field.label)).
		self.assertIn("CRM Territory", {f.options for f in frappe.get_meta("CRM Deal").fields})
		keys = shell_dictionary.runtime_keys(frozenset({"CRM Deal"}))
		self.assertIn(frappe.get_meta("CRM Territory").get_field("territory_manager").label, keys)

	def test_after_migrate_hooks_of_later_apps_keep_the_trimmed_set(self):
		a, b, c, d = self.patched({"Ventas": "Sales"}, enqueue=lambda m, **kw: None)
		with a, b, c, d:
			shell_dictionary.rebuild()
			version = _translations_version()
			# doco's after_migrate re-saves its custom fields, then bench clears the cache.
			shell_dictionary.clear()
			frappe.local.cache.pop(frappe.cache.make_key(shell_dictionary.CACHE_KEY), None)
			self.assertEqual(_translations_version(), version)
			response = translations(version)
		self.assertEqual(response.headers["Cache-Control"], "private, max-age=31536000, immutable")

	def test_migrate_rebuilds_the_set_for_the_site_languages_at_once(self):
		self.assertIn("crm.shell_dictionary.rebuild", frappe.get_hooks("after_migrate"))
		self.assertNotIn("crm.shell_dictionary.clear", frappe.get_hooks("after_migrate"))
		languages = shell_dictionary.site_languages()
		self.assertIn(frappe.local.lang, languages)
		self.assertIn(frappe.db.get_single_value("System Settings", "language"), languages)
		messages = {"Ventas": "Sales"}
		self.page_version(messages)
		self.assertTrue(self.page_version(messages), "a version is cached")
		a, b, c, d = self.patched({"Ventas": "Revenue"}, enqueue=RuntimeError("no queue after migrate"))
		with a, b, c, d:
			shell_dictionary.rebuild()
			# The page links the fresh build at once: nothing is queued, no whole dictionary.
			version = _translations_version()
			self.assertEqual(len(version), 16)
			self.assertIn("Revenue", translations(version).get_data(as_text=True))

	def test_meta_changes_drop_the_cached_set(self):
		messages = {"Ventas": "Sales"}
		self.page_version(messages)
		self.assertTrue(self.page_version(messages))
		frappe.make_property_setter(
			{
				"doctype": "CRM Deal",
				"fieldname": "territory",
				"property": "label",
				"value": "Zona",
				"property_type": "Data",
			}
		)
		self.assertIsNone(frappe.cache.hget(shell_dictionary.CACHE_KEY, "v|" + self._field(messages)))
		self.page_version(messages)
		self.assertTrue(self.page_version(messages))
		shell_dictionary.clear()
		self.assertIsNone(frappe.cache.hget(shell_dictionary.CACHE_KEY, "v|" + self._field(messages)))

	def _field(self, messages):
		a, b, c, d = self.patched(messages)
		with a, b, c, d:
			return shell_dictionary._field()

	def test_a_missing_keys_file_is_logged_once_outside_developer_mode(self):
		shell_dictionary._warned_missing.clear()
		logger = MagicMock()
		with (
			patch("frappe.get_app_path", return_value="/nonexistent/translation-keys.json"),
			patch("frappe.logger", return_value=logger),
			patch.dict(frappe.conf, {"developer_mode": 1}),
		):
			self.assertEqual(shell_dictionary.build_literals(), FULL)
			logger.warning.assert_not_called()
			frappe.conf.developer_mode = 0
			self.assertEqual(shell_dictionary.build_literals(), FULL)
			self.assertEqual(shell_dictionary.build_literals(), FULL)
		logger.warning.assert_called_once()
		self.assertIn("translation-keys.json", logger.warning.call_args[0][0])
		shell_dictionary._warned_missing.clear()

	def first_part(self, first, records=frozenset()):
		return (
			patch("crm.shell_dictionary.build_first_literals", return_value=first),
			patch("crm.shell_dictionary.record_keys", return_value=set(records)),
			patch("crm.shell_dictionary.runtime_keys", return_value=set(records)),
		)

	def test_the_first_part_is_the_first_screens_keys_under_its_own_immutable_version(self):
		dictionary = {
			"Hoy": "Hoy",
			"Deals": "Tratos",
			"Open": "Abrir",
			"Open:Hoy": "Abrir hoy",
			"Won": "Ganado",
			"Unused": "Sin uso",
		}
		listing = ("abc", frozenset({"Hoy", "Deals", "Open"}))
		a, b, c = self.first_part(frozenset({"Hoy", "Open"}), records={"Won"})
		with a, b, c:
			self.page_version(dictionary, listing=listing)
			v = self.page_version(dictionary, listing=listing)
			x, y, z, w = self.patched(dictionary, listing=listing)
			with x, y, z, w:
				first = shell_dictionary.first_version()
			self.assertEqual(len(first), 16)
			self.assertNotEqual(first, v)
			response = self.serve(dictionary, v=first, part="first", listing=listing)
			self.assertEqual(response.headers["Cache-Control"], "private, max-age=31536000, immutable")
			# Its own global, so it never stands in for the whole set; a stage name the server sends
			# (a record) is in it, a route's words are not.
			self.assertEqual(
				response.get_data(as_text=True),
				'window.translated_messages_first = JSON.parse(\'{"Hoy":"Hoy","Open":"Abrir",'
				'"Open:Hoy":"Abrir hoy","Won":"Ganado"}\');',
			)
			whole = self.serve(dictionary, v=v, listing=listing).get_data(as_text=True)
			self.assertTrue(whole.startswith("window.translated_messages = "))
			self.assertIn('"Deals":"Tratos"', whole)
			# Another version of the first part revalidates instead of pinning old content.
			stale = self.serve(dictionary, v="0" * 16, part="first", listing=listing)
			self.assertEqual(stale.headers["Cache-Control"], "private, no-cache")

	def test_the_landing_route_links_the_first_part_and_any_other_path_the_whole_set(self):
		listing = ("abc", frozenset({"Hoy"}))
		a, b, c = self.first_part(frozenset({"Hoy"}))
		with a, b, c:
			self.page_version({"Hoy": "Hoy"}, listing=listing)
			v = self.page_version({"Hoy": "Hoy"}, listing=listing)
			x, y, z, w = self.patched({"Hoy": "Hoy"}, listing=listing)
			with x, y, z, w:
				first = shell_dictionary.first_version()
				for path in ("/crm", "/crm/", "/crm/hoy", "/crm/hoy?x=1"):
					self.assertEqual(
						_translations_queries(path, v), (f"part=first&v={first}", f"v={v}"), path
					)
				for path in ("/crm/deals/CRM-DEAL-1", "/crm/inbox", "/crm/hoyx", ""):
					self.assertEqual(_translations_queries(path, v), (f"v={v}", ""), path)
				# No built set yet: the whole dictionary under the empty version, as before.
				self.assertEqual(_translations_queries("/crm", ""), ("v=", ""))

	def test_a_set_without_a_first_part_links_the_whole_set_and_answers_part_first_with_it(self):
		# No build listing (vite dev, an unbuilt tree): no first part at all.
		messages = {"Hoy": "Hoy"}
		self.page_version(messages)
		v = self.page_version(messages)
		x, y, z, w = self.patched(messages)
		with x, y, z, w:
			self.assertEqual(shell_dictionary.first_version(), "")
			self.assertEqual(_translations_queries("/crm", v), (f"v={v}", ""))
		# A tuple cached by the code before first parts: read as a set without one.
		with x, y, z, w:
			field = shell_dictionary._field()
		frappe.cache.hset(shell_dictionary.CACHE_KEY, "p|" + field, (v, b"window.translated_messages = {};"))
		frappe.cache.hdel(shell_dictionary.CACHE_KEY, "fv|" + field)
		with x, y, z, w:
			self.assertEqual(shell_dictionary.first_version(), "")
			self.assertEqual(shell_dictionary.script("first"), ("", b"window.translated_messages = {};"))
		response = self.serve(messages, v="", part="first")
		self.assertEqual(response.headers["Cache-Control"], "private, no-cache")

	def test_a_cache_clear_restores_the_first_part_from_the_site_store(self):
		dictionary = {"Hoy": "Hoy", "Deals": "Tratos"}
		listing = ("abc", frozenset({"Hoy", "Deals"}))
		a, b, c = self.first_part(frozenset({"Hoy"}))
		with a, b, c:
			self.page_version(dictionary, listing=listing)
			self.page_version(dictionary, listing=listing)
			x, y, z, w = self.patched(dictionary, listing=listing)
			with x, y, z, w:
				first = shell_dictionary.first_version()
			frappe.cache.delete_value(shell_dictionary.CACHE_KEY)
			frappe.local.cache.pop(frappe.cache.make_key(shell_dictionary.CACHE_KEY), None)

			def never(method, **kwargs):
				self.fail("a stored set needs no build")

			x, y, z, w = self.patched(dictionary, listing=listing, enqueue=never)
			with x, y, z, w:
				self.assertEqual(shell_dictionary.first_version(), first)
			body = self.serve(dictionary, v=first, part="first", listing=listing, enqueue=never)
			self.assertEqual(body.headers["Cache-Control"], "private, max-age=31536000, immutable")
			self.assertNotIn("Tratos", body.get_data(as_text=True))
		# A file the code before first parts stored has none.
		data = shell_dictionary._read(shell_dictionary._stored_files()[0])
		data.pop("first_version")
		data.pop("first_payload")
		self.assertEqual(shell_dictionary._stored_first(data), ("", b""))

	def test_first_messages_keep_a_context_key_whose_message_is_on_the_first_screen(self):
		shipped = {"Open": "Abrir", "Open:Compras": "Abrir pedido", "Close:Compras": "Cerrar", "Hoy": "Hoy"}
		self.assertEqual(
			shell_dictionary.first_messages(shipped, {"Open", "Hoy"}),
			{"Open": "Abrir", "Open:Compras": "Abrir pedido", "Hoy": "Hoy"},
		)

	def test_record_keys_are_the_record_names_among_the_runtime_keys(self):
		if not frappe.db.exists("CRM Deal Status", "Won"):
			frappe.get_doc({"doctype": "CRM Deal Status", "deal_status": "Won"}).insert(
				ignore_permissions=True
			)
		named = frozenset({"CRM Deal", "CRM Deal Status"})
		records = shell_dictionary.record_keys(named)
		self.assertIn("Won", records)
		self.assertNotIn("ToDo", records)
		self.assertTrue(records <= shell_dictionary.runtime_keys(named))
