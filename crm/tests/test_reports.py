"""Native regression fixtures for commercial metrics, scopes and period boundaries.

Native database proof for cohort definitions, scopes and report drill-downs.

Resultados composes the owning apps' cards: per-card refusal and failure,
margin only for cost readers, Company User Permission scope, a per-user cache
that a submitted or cancelled sale retires.

CRM's Resultados cards: the periods and comparison windows they count in, and the
Recomendación card that reads Encuestas' own number.

What Equipo's Metas (doco.metas) reads from the CRM: response SLA verdicts, the
inbox's per-person figures as indicators, and every indicator's contract.

Resultados cards as Tablero sources (crm/tableros.py): which cards a person
is offered, the board's period as a Resultados query, and a card's answer as a
widget's payload, refusal included.

Native workload permissions, controller continuity and partial-failure evidence.
"""

import json
import unittest
from datetime import date, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from unittest import TestCase, skipIf
from unittest.mock import patch

import frappe
from frappe.custom.doctype.property_setter.property_setter import make_property_setter
from frappe.tests import IntegrationTestCase, UnitTestCase
from frappe.utils import (
	CallbackManager,
	add_days,
	add_to_date,
	date_diff,
	get_datetime,
	now_datetime,
	nowdate,
	today,
)

from crm import metas
from crm.api.dashboard import (
	get_average_deal_value,
	get_average_ongoing_deal_value,
	get_average_time_to_close_a_deal,
	get_average_time_to_close_a_lead,
	get_average_won_deal_value,
	get_base_currency_symbol,
	get_chart,
	get_dashboard,
	get_deal_status_change_counts,
	get_deals_by_salesperson,
	get_deals_by_source,
	get_deals_by_stage_axis,
	get_deals_by_stage_donut,
	get_deals_by_territory,
	get_forecasted_revenue,
	get_funnel_conversion,
	get_leads_by_source,
	get_lost_deal_reasons,
	get_ongoing_deals,
	get_pipeline_funnel,
	get_sales_trend,
	get_total_leads,
	get_won_deals,
)
from crm.api.doc import aggregate_deal_metrics
from crm.api.list_columns_crm import WEIGHTED, enrich
from crm.api.sales_reports import get_records, get_report
from crm.api.workload import get_work_items, get_workload, reassign_bulk
from crm.pipeline.api import get_deal_amounts
from crm.pipeline.queries import stages
from crm.resultados_routes import is_resultados_path

try:
	from crm import resultados_cards, tableros
	from crm.api import resultados
	from crm.resultados_cards import _pct, compare_window, window

	HAS_FRAPPE = True
except ImportError:  # bench-free run
	HAS_FRAPPE = False


class TestDashboard(IntegrationTestCase):
	@classmethod
	def setUpClass(cls):
		"""Set up test records once for all tests"""
		super().setUpClass()

		# An upgraded/full-suite site can already contain these fixture values.
		# Own explicit new identities rather than depending on the native generator's
		# shared journal, which is reset per CLI run but retained between classes.
		cls.from_date = "1998-02-01"
		cls.to_date = "1998-02-28"
		cls._before = cls._snapshot_records()
		cls._protected = cls._before
		cls.addClassCleanup(cls._restore_fixture)
		previous_start = add_days(cls.from_date, -date_diff(cls.to_date, cls.from_date) - 1)
		for doctype, fields in cls._report_dates().items():
			for field in fields:
				if frappe.db.exists(
					doctype, {field: ["between", [previous_start, add_days(cls.to_date, 1)]]}
				):
					raise AssertionError(f"Dashboard fixture period is not empty: {doctype}.{field}")
		cls.user = "crm.manager@example.com"  # CRM manager from test_records.json
		cls.user2_email = "crm.user1@example.com"  # Test user from test_records.json

		# These roots have stable field-based names. Do not recursively generate the
		# companion Link graph or update already existing roots to satisfy the test.
		for doctype, identity in (
			("CRM Lead Status", "lead_status"),
			("CRM Deal Status", "deal_status"),
			("CRM Lead Source", "source_name"),
			("CRM Lost Reason", "lost_reason"),
			("CRM Organization", "organization_name"),
		):
			for record in cls._fixture_records(doctype):
				if not frappe.db.exists(doctype, record[identity]):
					frappe.get_doc(record).insert()
		prerequisites = cls._snapshot_records()
		cls._assert_existing_unchanged(prerequisites)
		cls._protected = prerequisites
		cls._owned = {}
		for doctype, count in (("CRM Lead", 35), ("CRM Deal", 32)):
			records = cls._fixture_records(doctype)
			if len(records) != count or any(record.get("name") for record in records):
				raise AssertionError(f"Dashboard fixture identity/count contract changed: {doctype}")
			cls._owned[doctype] = {frappe.get_doc(record).insert().name for record in records}
			if len(cls._owned[doctype]) != count:
				raise AssertionError(f"Dashboard fixture did not create distinct {doctype} identities")
		cls._isolate_new_cohort()

	@classmethod
	def _fixture_records(cls, doctype):
		path = Path(frappe.get_app_path("crm", "fcrm", "doctype", frappe.scrub(doctype), "test_records.json"))
		records = json.loads(path.read_text())
		if any(record.get("doctype") != doctype for record in records):
			raise AssertionError(f"Unexpected DocType in Dashboard fixture: {doctype}")
		return records

	@classmethod
	def _report_dates(cls):
		return {
			"CRM Lead": ("creation",),
			"CRM Deal": ("creation", "closed_date", "expected_closure_date"),
		}

	@classmethod
	def _snapshot_records(cls):
		return {
			doctype: {row.name: dict(row) for row in frappe.get_all(doctype, fields=["*"])}
			for doctype in ("CRM Lead", "CRM Deal", "CRM Status Change Log")
		}

	@classmethod
	def _assert_existing_unchanged(cls, current):
		for doctype, rows in cls._protected.items():
			if any(current[doctype].get(name) != row for name, row in rows.items()):
				raise AssertionError(f"Dashboard fixture changed preexisting {doctype} records")

	@classmethod
	def _isolate_new_cohort(cls):
		after = cls._snapshot_records()
		cls._assert_existing_unchanged(after)
		owned = cls._owned
		for doctype, names in owned.items():
			if set(after[doctype]) - set(cls._protected[doctype]) != names:
				raise AssertionError(f"Dashboard generated unexpected {doctype} identities")
		# One whole-day shift preserves lead/closure intervals and history duration.
		first_creation = min(
			get_datetime(after[doctype][name]["creation"])
			for doctype, names in owned.items()
			for name in names
		)
		days = date_diff("1998-02-15", first_creation)
		for doctype, names in owned.items():
			for name in names:
				row = after[doctype][name]
				values = {
					field: add_days(row[field], days)
					for field in cls._report_dates()[doctype]
					if row.get(field)
				}
				if not cls.from_date <= str(values["creation"])[:10] <= cls.to_date:
					raise AssertionError("Dashboard fixture creation spans beyond the reserved period")
				frappe.db.set_value(doctype, name, values, update_modified=False)
		for name, row in after["CRM Status Change Log"].items():
			if name in cls._protected["CRM Status Change Log"]:
				continue
			if row["parenttype"] not in owned or row["parent"] not in owned[row["parenttype"]]:
				raise AssertionError("Dashboard fixture generated history outside its owned cohort")
			values = {
				field: add_days(row[field], days)
				for field in ("creation", "from_date", "to_date")
				if row.get(field)
			}
			frappe.db.set_value("CRM Status Change Log", name, values, update_modified=False)
		cls._assert_existing_unchanged(cls._snapshot_records())

	@classmethod
	def _restore_fixture(cls):
		try:
			cls._assert_existing_unchanged(cls._snapshot_records())
		finally:
			frappe.db.rollback()
		if cls._snapshot_records() != cls._before:
			raise AssertionError("Dashboard class rollback did not restore the original records/history")

	def setUp(self):
		super().setUp()
		frappe.db.savepoint("dashboard_method")
		self.addCleanup(self._restore_method)

	def _restore_method(self):
		frappe.db.rollback(save_point="dashboard_method")
		frappe.clear_cache(doctype="FCRM Settings")

	def test_get_total_leads(self):
		"""Test get_total_leads returns correct lead count and delta calculation"""
		result = get_total_leads(self.from_date, self.to_date)

		# Verify actual count from test data
		self.assertEqual(result["title"], "Total leads")
		self.assertEqual(result["value"], 35)  # 35 leads from test_records.json
		self.assertIsInstance(result["delta"], (int, float))
		self.assertEqual(result["deltaSuffix"], "%")

		# Test with user filter - crm.user1@example.com owns 3 leads
		result_user = get_total_leads(self.from_date, self.to_date, self.user2_email)
		self.assertEqual(result_user["value"], 3)
		self.assertLessEqual(result_user["value"], result["value"])

		# Verify user's leads are subset of total
		self.assertGreater(result["value"], result_user["value"])

	def test_get_ongoing_deals(self):
		"""Test get_ongoing_deals returns correct non-won/lost deal count"""
		result = get_ongoing_deals(self.from_date, self.to_date)

		# Verify actual count: 13 Qualification + 8 Negotiation = 21
		self.assertEqual(result["title"], "Ongoing deals")
		self.assertEqual(result["value"], 21)

		# Verify it's not counting won/lost deals
		all_deals = frappe.db.count("CRM Deal")
		self.assertLess(result["value"], all_deals)

		# Test with user filter - crm.user1@example.com owns 2 ongoing deals
		result_user = get_ongoing_deals(self.from_date, self.to_date, self.user2_email)
		self.assertEqual(result_user["value"], 2)

		# Verify user owns subset of ongoing deals
		self.assertLess(result_user["value"], result["value"])

	def test_get_average_ongoing_deal_value(self):
		"""Test get_average_ongoing_deal_value calculates correct average"""
		result = get_average_ongoing_deal_value(self.from_date, self.to_date)

		self.assertEqual(result["title"], "Avg. ongoing deal value")

		# Expected average of ongoing deals (13 Qualification + 8 Negotiation = 21 deals)
		# Qualification: 50k,75k,100k,25k,80k,60k,90k,45k,70k,55k,85k,65k,95k = 895,000 / 13 = 68,846.15
		# Negotiation: 120k,110k,130k,105k,115k,125k,140k,135k = 980,000 / 8 = 122,500
		# Combined: 1,875,000 / 21 = 89,285.71
		expected_avg = 89285.71
		self.assertAlmostEqual(result["value"], expected_avg, places=2)
		self.assertIsNotNone(result["prefix"])  # Should have currency symbol
		self.assertIsInstance(result["delta"], (int, float))

		# Test with user filter - crm.user1@example.com owns 2 ongoing deals
		result_user = get_average_ongoing_deal_value(self.from_date, self.to_date, self.user2_email)
		# User1 has 2 deals: Cloud Systems (90k) + Smart Solutions (70k) = 160k / 2 = 80,000
		expected_user_avg = 80000.0
		self.assertAlmostEqual(result_user["value"], expected_user_avg, places=2)

		# Both should have same currency symbol
		self.assertEqual(result["prefix"], result_user["prefix"])

	def test_get_won_deals(self):
		"""Test get_won_deals returns correct won deal count"""
		result = get_won_deals(self.from_date, self.to_date)

		self.assertEqual(result["title"], "Won deals")
		self.assertEqual(result["value"], 8)  # 8 won deals from test_records.json
		self.assertIsNotNone(result.get("tooltip"))

		# Verify won deals is less than total deals
		ongoing_result = get_ongoing_deals(self.from_date, self.to_date)
		total_won_and_ongoing = result["value"] + ongoing_result["value"]
		all_deals = frappe.db.count("CRM Deal")
		self.assertLessEqual(total_won_and_ongoing, all_deals)

		# Test with user filter - crm.user1@example.com owns 0 won deals
		result_user = get_won_deals(self.from_date, self.to_date, self.user2_email)
		self.assertEqual(result_user["value"], 0)

		# User owns no won deals but has ongoing deals
		ongoing_user = get_ongoing_deals(self.from_date, self.to_date, self.user2_email)
		self.assertGreater(ongoing_user["value"], result_user["value"])

	def test_won_deals_read_the_closing_date_index(self):
		"""get_won_deals bounds its read to its two windows; closed_date carries the index it reads.
		Frappe names it `closed_date` on a new site and `closed_date_index` when a migrate adds it."""
		index = frappe.db.get_column_index("tabCRM Deal", "closed_date", unique=False)
		self.assertTrue(index)
		plan = frappe.db.sql(
			"explain select name from `tabCRM Deal` where closed_date >= %s and closed_date < %s",
			(self.from_date, self.to_date),
			as_dict=True,
		)[0]
		self.assertIn(index.Key_name, (plan.possible_keys or "").split(","))

	def test_get_average_won_deal_value(self):
		"""Test get_average_won_deal_value calculates correct average for won deals"""
		result = get_average_won_deal_value(self.from_date, self.to_date)

		self.assertEqual(result["title"], "Avg. won deal value")

		# Expected average of won deals: 8 deals
		# 150k,160k,145k,170k,155k,165k,175k,180k = 1,300,000 / 8 = 162,500
		expected_avg = 162500.0
		won_count = get_won_deals(self.from_date, self.to_date)["value"]
		if won_count > 0:
			self.assertAlmostEqual(result["value"], expected_avg, places=2)
		else:
			self.assertEqual(result["value"], 0)

		# Test with user filter - user2 has no won deals
		result_user = get_average_won_deal_value(self.from_date, self.to_date, self.user2_email)
		self.assertEqual(result_user["value"], 0)  # No won deals = 0 average

		# Verify currency consistency
		self.assertEqual(result["prefix"], result_user["prefix"])

	def test_get_average_deal_value(self):
		"""Test get_average_deal_value for all non-lost deals includes won + ongoing"""
		result = get_average_deal_value(self.from_date, self.to_date)

		self.assertEqual(result["title"], "Avg. deal value")

		# Expected average: Ongoing (21 deals: 13 Qualification + 8 Negotiation, $1,875k) + Won (8 deals, $1,300k)
		# Total: 29 non-lost deals, $3,175k / 29 = 109,482.76
		expected_avg = 109482.76
		self.assertAlmostEqual(result["value"], expected_avg, places=2)

		self.assertIn(
			"ongoing & won", result["tooltip"].lower()
		)  # Verify tooltip describes ongoing & won deals

		# Test with user filter - crm.user1@example.com owns 2 ongoing deals (no won)
		result_user = get_average_deal_value(self.from_date, self.to_date, self.user2_email)
		# User1 has 2 ongoing deals: 90k + 70k = 160k / 2 = 80,000
		expected_user_avg = 80000.0
		self.assertAlmostEqual(result_user["value"], expected_user_avg, places=2)

	def test_get_average_time_to_close_a_lead(self):
		"""Test get_average_time_to_close_a_lead calculates time from lead creation"""
		result = get_average_time_to_close_a_lead(self.from_date, self.to_date)

		self.assertEqual(result["title"], "Avg. time to close a lead")
		self.assertEqual(result["value"], 0)  # Test records created on same day
		self.assertEqual(result["suffix"], " days")

		# Test with user filter
		result_user = get_average_time_to_close_a_lead(self.from_date, self.to_date, self.user2_email)
		self.assertEqual(result_user["value"], 0)  # Test records created on same day

	def test_get_average_time_to_close_a_deal(self):
		"""Test get_average_time_to_close_a_deal calculates time from deal creation"""
		result = get_average_time_to_close_a_deal(self.from_date, self.to_date)

		self.assertEqual(result["title"], "Avg. time to close a deal")
		self.assertEqual(result["value"], 0)  # Test records created on same day
		self.assertEqual(result.get("suffix", ""), " days")

		# Test with user filter
		result_user = get_average_time_to_close_a_deal(self.from_date, self.to_date, self.user2_email)
		self.assertEqual(result_user["value"], 0)  # Test records created on same day

	def test_get_sales_trend(self):
		"""Test get_sales_trend returns correct time series data"""
		result = get_sales_trend(self.from_date, self.to_date)

		self.assertEqual(result["title"], "Sales trend")
		self.assertEqual(len(result["series"]), 3)  # leads, deals, won_deals
		self.assertEqual(result["series"][0]["name"], "leads")
		self.assertEqual(result["series"][1]["name"], "deals")
		self.assertEqual(result["series"][2]["name"], "won_deals")

		# Verify data points exist
		self.assertIsInstance(result["data"], list)
		if len(result["data"]) > 0:
			# Each data point should have date and values
			first_point = result["data"][0]
			self.assertIsInstance(first_point, dict)

		# Test with user filter
		result_user = get_sales_trend(self.from_date, self.to_date, self.user2_email)
		self.assertIn("data", result_user)
		self.assertEqual(len(result_user["series"]), 3)

		# User data should be subset of total data
		self.assertLessEqual(len(result_user["data"]), len(result["data"]) if result["data"] else 0)

	def test_get_forecasted_revenue(self):
		"""Test get_forecasted_revenue returns forecasted vs actual revenue comparison"""
		result = get_forecasted_revenue(self.from_date, self.to_date)

		self.assertEqual(result["title"], "Open forecast and won value")

		# Should have both forecasted and actual series
		if result["series"]:
			series_names = [s["name"] for s in result["series"]]
			self.assertIn("forecasted", series_names)
			self.assertIn("actual", series_names)

		result_user = get_forecasted_revenue(self.from_date, self.to_date, self.user2_email)
		self.assertIn("data", result_user)
		self.assertIn("series", result_user)

	def test_get_funnel_conversion(self):
		"""Test get_funnel_conversion returns correct pipeline funnel data"""
		result = get_funnel_conversion(self.from_date, self.to_date)

		self.assertEqual(result["title"], "Lead conversion")
		self.assertGreater(len(result["data"]), 0)

		# Verify funnel starts with Leads
		self.assertEqual(result["data"][0]["stage"], "Leads")
		self.assertEqual(result["data"][0]["count"], 35)  # 35 leads from test_records.json

		# Verify funnel stages are in order and counts decrease or stay same (funnel effect)
		for i in range(len(result["data"]) - 1):
			current_count = result["data"][i]["count"]
			next_count = result["data"][i + 1]["count"]
			# Each stage should have equal or fewer than previous (funnel narrows)
			self.assertGreaterEqual(
				current_count,
				next_count,
				f"Funnel should narrow or stay same: {result['data'][i]['stage']} ({current_count}) should be >= {result['data'][i + 1]['stage']} ({next_count})",
			)

		# Test with user filter - crm.user1@example.com owns 3 leads
		result_user = get_funnel_conversion(self.from_date, self.to_date, self.user2_email)
		self.assertIn("data", result_user)
		self.assertGreater(len(result_user["data"]), 0)
		self.assertEqual(result_user["data"][0]["stage"], "Leads")
		self.assertEqual(result_user["data"][0]["count"], 3)

		# User's funnel should be subset of total
		for i in range(min(len(result["data"]), len(result_user["data"]))):
			self.assertLessEqual(result_user["data"][i]["count"], result["data"][i]["count"])

	def test_get_deals_by_stage_axis(self):
		"""Test get_deals_by_stage_axis returns deal distribution by stage"""
		result = get_deals_by_stage_axis(self.from_date, self.to_date)

		self.assertEqual(result["title"], "Deals by stage")

		# Should have data for stages
		if result["data"]:
			# Each entry should have stage name and count
			for entry in result["data"]:
				self.assertIn("stage", entry)
				self.assertIn("count", entry)  # API uses 'count' not 'deals'
				self.assertGreater(entry["count"], 0)

		result_user = get_deals_by_stage_axis(self.from_date, self.to_date, self.user2_email)
		self.assertIsInstance(result_user["data"], list)

	def test_get_deals_by_stage_donut(self):
		"""Test get_deals_by_stage_donut returns proper donut chart data"""
		result = get_deals_by_stage_donut(self.from_date, self.to_date)

		self.assertEqual(result["title"], "Deals by stage")

		# Donut chart should have proper structure
		if result["data"]:
			total_count = sum(
				entry.get("count", 0) for entry in result["data"]
			)  # API uses 'count' not 'deals'
			self.assertGreater(total_count, 0)

		result_user = get_deals_by_stage_donut(self.from_date, self.to_date, self.user2_email)
		self.assertIsInstance(result_user["data"], list)

	def test_get_lost_deal_reasons(self):
		"""Test get_lost_deal_reasons returns distribution of loss reasons"""
		result = get_lost_deal_reasons(self.from_date, self.to_date)

		self.assertEqual(result["title"], "Lost deal reasons")

		# Lost reasons only apply to lost deals
		if result["data"]:
			for entry in result["data"]:
				self.assertIn("reason", entry)
				self.assertIn("count", entry)

		result_user = get_lost_deal_reasons(self.from_date, self.to_date, self.user2_email)
		self.assertIsInstance(result_user["data"], list)

	def test_get_leads_by_source(self):
		"""Test get_leads_by_source returns source distribution"""
		result = get_leads_by_source(self.from_date, self.to_date)

		self.assertEqual(result["title"], "Leads by source")

		# Should have source data
		if result["data"]:
			total_leads = sum(entry.get("count", 0) for entry in result["data"])  # API uses 'count'
			self.assertEqual(total_leads, 35)  # Total leads from test data

		result_user = get_leads_by_source(self.from_date, self.to_date, self.user2_email)
		if result_user["data"]:
			user_total = sum(entry.get("count", 0) for entry in result_user["data"])  # API uses 'count'
			self.assertEqual(user_total, 3)  # user1 owns 3 leads

	def test_get_deals_by_source(self):
		"""Test get_deals_by_source returns source distribution"""
		result = get_deals_by_source(self.from_date, self.to_date)

		self.assertEqual(result["title"], "Deals by source")
		self.assertIsInstance(result["data"], list)

		result_user = get_deals_by_source(self.from_date, self.to_date, self.user2_email)
		self.assertIsInstance(result_user["data"], list)

	def test_get_deals_by_territory(self):
		"""Test get_deals_by_territory returns geographic distribution"""
		result = get_deals_by_territory(self.from_date, self.to_date)

		self.assertEqual(result["title"], "Deals by territory")
		self.assertIsInstance(result["data"], list)

		result_user = get_deals_by_territory(self.from_date, self.to_date, self.user2_email)
		self.assertIsInstance(result_user["data"], list)

	def test_get_deals_by_salesperson(self):
		"""Test get_deals_by_salesperson returns per-user performance"""
		result = get_deals_by_salesperson(self.from_date, self.to_date)

		self.assertEqual(result["title"], "Deals by salesperson")

		# Should show different salespeople
		if result["data"]:
			for entry in result["data"]:
				self.assertIn("salesperson", entry)
				self.assertIn("deals", entry)

		result_user = get_deals_by_salesperson(self.from_date, self.to_date, self.user2_email)
		self.assertIn("data", result_user)

	def test_get_base_currency_symbol(self):
		"""Test get_base_currency_symbol returns correct currency symbol"""
		# Set USD as base currency
		if not frappe.db.exists("FCRM Settings"):
			frappe.get_doc(
				{
					"doctype": "FCRM Settings",
					"currency": "USD",
				}
			).insert()
		else:
			frappe.db.set_single_value("FCRM Settings", "currency", "USD")

		symbol = get_base_currency_symbol()

		self.assertIsNotNone(symbol)
		self.assertIsInstance(symbol, str)
		self.assertGreater(len(symbol), 0)  # Should not be empty
		# Common currency symbols
		self.assertIn(symbol, ["$", "€", "£", "¥", "₹", "USD"])

	def test_get_dashboard(self):
		"""Test get_dashboard returns complete layout with valid data"""
		result = get_dashboard(self.from_date, self.to_date)

		self.assertIsInstance(result, list)
		self.assertGreater(len(result), 0)  # Should have layout items

		# Each layout item should have required fields
		for item in result:
			self.assertIn("name", item)
			self.assertIsInstance(item["name"], str)
			self.assertTrue(item["name"])  # Name should not be empty

	def test_get_chart(self):
		"""Test get_chart returns correct chart data for valid chart names"""
		result = get_chart("total_leads", "number", self.from_date, self.to_date)

		self.assertEqual(result["value"], 35)  # Should match get_total_leads
		self.assertIsInstance(result["value"], (int, float))
		self.assertIsNotNone(result.get("title"))

	def test_get_chart_invalid_name(self):
		"""Test get_chart returns proper error for invalid chart name"""
		result = get_chart("invalid_chart_name", "number", self.from_date, self.to_date)

		self.assertIsNotNone(result.get("error"))
		self.assertGreater(len(result["error"]), 0)

	def test_get_deal_status_change_counts(self):
		"""Test get_deal_status_change_counts returns status transition data"""
		result = get_deal_status_change_counts(self.from_date, self.to_date)

		self.assertIsInstance(result, list)
		# May be empty if no status changes recorded
		if result:
			for entry in result:
				self.assertIsInstance(entry, dict)

	def test_user_filtering_isolation(self):
		"""Test that user filtering correctly isolates data across metrics"""
		result_crm_user = get_total_leads(self.from_date, self.to_date, self.user2_email)
		result_all = get_total_leads(self.from_date, self.to_date, "")

		self.assertEqual(result_crm_user["value"], 3)  # crm.user1@example.com owns 3 leads
		self.assertEqual(result_all["value"], 35)  # 35 total leads
		self.assertGreater(result_all["value"], result_crm_user["value"])

	def test_date_range_filtering(self):
		"""Test that date range filtering works correctly"""
		result_current = get_total_leads(self.from_date, self.to_date)

		self.assertIsNotNone(result_current["value"])
		self.assertGreater(result_current["value"], 0)  # Should have leads created

	# ============================================================
	# EDGE CASE TESTS - Testing boundary conditions and errors
	# ============================================================

	def test_empty_date_range(self):
		"""Test behavior with empty/future date range"""
		# Future date range with no data
		future_start = add_days(nowdate(), 365)
		future_end = add_days(nowdate(), 400)

		result = get_total_leads(future_start, future_end)
		self.assertEqual(result["value"], 0)

		# Should handle gracefully without errors
		result_deals = get_ongoing_deals(future_start, future_end)
		self.assertEqual(result_deals["value"], 0)

	def test_invalid_date_order(self):
		"""An inverted period is rejected, not presented as a valid empty metric."""
		for method in (get_total_leads, get_ongoing_deals):
			with self.subTest(method=method.__name__), self.assertRaises(frappe.ValidationError):
				method(self.to_date, self.from_date)

	def test_nonexistent_user_filter(self):
		"""Test filtering by non-existent user"""
		result = get_total_leads(self.from_date, self.to_date, "nonexistent@example.com")

		# Should return 0 for non-existent user
		self.assertEqual(result["value"], 0)

	def test_chart_with_empty_name(self):
		"""Test get_chart with empty chart name"""
		result = get_chart("", "number", self.from_date, self.to_date)

		self.assertIsNotNone(result.get("error"))

	def test_chart_with_none_values(self):
		"""Test get_chart handles None parameters gracefully"""
		result = get_chart("total_leads", "number", None, None)

		# Should handle gracefully
		self.assertTrue("value" in result or "error" in result)

	# ============================================================
	# BUSINESS LOGIC VALIDATION TESTS
	# ============================================================

	def test_deal_counts_consistency(self):
		"""Test that ongoing + won + lost deals = total deals"""
		ongoing = get_ongoing_deals(self.from_date, self.to_date)["value"]
		won = get_won_deals(self.from_date, self.to_date)["value"]

		# Get lost deals count
		lost_deals = frappe.db.count(
			"CRM Deal",
			{
				"creation": ["between", [self.from_date, self.to_date]],
				"status": ["in", frappe.db.get_list("CRM Deal Status", {"type": "Lost"}, pluck="name")],
			},
		)

		total_deals_by_type = ongoing + won + lost_deals
		total_deals = frappe.db.count("CRM Deal", {"creation": ["between", [self.from_date, self.to_date]]})

		# Total should match sum of all deal types
		self.assertEqual(
			total_deals_by_type,
			total_deals,
			f"Deal count mismatch: ongoing({ongoing}) + won({won}) + lost({lost_deals}) = {total_deals_by_type}, but total is {total_deals}",
		)

	def test_average_values_are_reasonable(self):
		"""Test that calculated averages match expected values from test data"""
		avg_ongoing = get_average_ongoing_deal_value(self.from_date, self.to_date)["value"]
		avg_won = get_average_won_deal_value(self.from_date, self.to_date)["value"]
		avg_all = get_average_deal_value(self.from_date, self.to_date)["value"]

		# Verify calculated averages match expected values
		self.assertAlmostEqual(avg_ongoing, 89285.71, places=2)  # $1,875,000 / 21 ongoing deals
		self.assertAlmostEqual(avg_won, 162500.0, places=2)  # $1,300,000 / 8 won deals
		self.assertAlmostEqual(avg_all, 109482.76, places=2)  # $3,175,000 / 29 non-lost deals

		# Business logic: won deals should have higher average than ongoing
		self.assertGreater(avg_won, avg_ongoing, "Won deals should have higher average than ongoing")

		# Average of all should be between ongoing and won
		self.assertGreater(avg_all, avg_ongoing, "All deals average should be greater than ongoing only")
		self.assertLess(avg_all, avg_won, "All deals average should be less than won only")

	def test_delta_calculation_logic(self):
		"""Test that delta values represent actual change"""
		result = get_total_leads(self.from_date, self.to_date)

		# Delta should exist and be a number
		self.assertIn("delta", result)
		self.assertIsInstance(result["delta"], (int, float))

		# Delta suffix should indicate percentage
		if "deltaSuffix" in result:
			self.assertEqual(result["deltaSuffix"], "%")

	def test_currency_symbol_consistency(self):
		"""Test that all value-based metrics use same currency symbol"""
		symbol1 = get_average_ongoing_deal_value(self.from_date, self.to_date).get("prefix")
		symbol2 = get_average_won_deal_value(self.from_date, self.to_date).get("prefix")
		symbol3 = get_average_deal_value(self.from_date, self.to_date).get("prefix")
		symbol4 = get_base_currency_symbol()

		# All should use same currency
		self.assertEqual(symbol1, symbol2)
		self.assertEqual(symbol2, symbol3)
		self.assertEqual(symbol3, symbol4)

	def test_user_isolation_across_multiple_metrics(self):
		"""Test that user filtering works consistently across all metrics"""
		user = self.user2_email

		# Get counts for user
		user_leads = get_total_leads(self.from_date, self.to_date, user)["value"]
		user_ongoing = get_ongoing_deals(self.from_date, self.to_date, user)["value"]
		user_won = get_won_deals(self.from_date, self.to_date, user)["value"]

		# Get total counts
		total_leads = get_total_leads(self.from_date, self.to_date)["value"]
		total_ongoing = get_ongoing_deals(self.from_date, self.to_date)["value"]
		total_won = get_won_deals(self.from_date, self.to_date)["value"]

		# User counts should be subset of totals
		self.assertLessEqual(user_leads, total_leads)
		self.assertLessEqual(user_ongoing, total_ongoing)
		self.assertLessEqual(user_won, total_won)

		# Verify specific user data matches expected
		self.assertEqual(user_leads, 3)  # crm.user1 owns 3 leads
		self.assertEqual(user_ongoing, 2)  # crm.user1 owns 2 ongoing deals
		self.assertEqual(user_won, 0)  # crm.user1 owns 0 won deals

	def test_time_to_close_calculations(self):
		"""Test that time to close metrics calculate correctly"""
		lead_time = get_average_time_to_close_a_lead(self.from_date, self.to_date)
		deal_time = get_average_time_to_close_a_deal(self.from_date, self.to_date)

		# Should have correct structure
		self.assertIn("value", lead_time)
		self.assertIn("suffix", lead_time)
		self.assertEqual(lead_time["suffix"], " days")

		self.assertIn("value", deal_time)
		self.assertIn("suffix", deal_time)
		self.assertEqual(deal_time["suffix"], " days")

		# Values should be non-negative
		self.assertGreaterEqual(lead_time["value"], 0)
		self.assertGreaterEqual(deal_time["value"], 0)

		# negativeIsBetter flag should be present (faster is better)
		if "negativeIsBetter" in lead_time:
			self.assertTrue(lead_time["negativeIsBetter"])
		if "negativeIsBetter" in deal_time:
			self.assertTrue(deal_time["negativeIsBetter"])

	def test_chart_data_types(self):
		"""Test that chart types return appropriate data structures"""
		# Number chart
		number_chart = get_chart("total_leads", "number", self.from_date, self.to_date)
		self.assertIn("value", number_chart)
		self.assertIsInstance(number_chart["value"], (int, float))

		# Test with different chart names
		charts = ["ongoing_deals", "won_deals", "total_leads"]
		for chart_name in charts:
			result = get_chart(chart_name, "number", self.from_date, self.to_date)
			self.assertIn("value", result, f"Chart {chart_name} missing value")
			self.assertIsInstance(result["value"], (int, float), f"Chart {chart_name} value not numeric")

	def test_dashboard_layout_structure(self):
		"""Test that dashboard returns valid layout with all required fields"""
		dashboard = get_dashboard(self.from_date, self.to_date)

		# Should be list of layout items
		self.assertIsInstance(dashboard, list)

		# Each item should have required fields
		for item in dashboard:
			self.assertIn("name", item)
			# Validate name is not empty
			self.assertTrue(item["name"])


def months(chart):
	return [{key: row[key] for key in ("month", "forecasted", "actual")} for row in chart["data"]]


class TestSalesMetrics(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		# The tenant-wide outlier guard depends on every deal on the site; these
		# fixtures pin it off, and the outlier tests pin their own threshold.
		frappe.flags.crm_metric_outlier_threshold = None
		frappe.db.set_single_value("FCRM Settings", "currency", "USD")
		self.key = frappe.generate_hash(length=8)
		self.user = f"metrics-{self.key}@example.invalid"
		frappe.get_doc(
			{
				"doctype": "User",
				"email": self.user,
				"first_name": "Metrics",
				"send_welcome_email": 0,
				"roles": [{"role": "Sales User"}],
			}
		).insert()
		self.statuses = {}
		for index, kind in enumerate(("Open", "Ongoing", "On Hold", "Won", "Lost")):
			self.statuses[kind] = (
				frappe.get_doc(
					{
						"doctype": "CRM Deal Status",
						"deal_status": f"Metrics {kind} {self.key}",
						"type": kind,
						"position": index + 1,
						"probability": 50,
					}
				)
				.insert()
				.name
			)
		self.pipeline = frappe.get_doc(
			{
				"doctype": "CRM Pipeline",
				"pipeline_name": f"Metrics {self.key}",
				"currency": "USD",
				"probability_policy": "Manual",
				"stages": [{"status": name, "probability": 50} for name in self.statuses.values()],
			}
		).insert()

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.flags.pop("crm_metric_outlier_threshold", None)
		super().tearDown()

	def deal(self, kind="Ongoing", expected=100, value=0, probability=50, **overrides):
		# Insert through native validation, then persist legacy/outcome fixtures without
		# fetching FX from the network or invoking unrelated ERP/repair integrations.
		# Ownership must be set at insert: the native lifecycle shares and assigns the
		# deal. Changing it with db_set would leave the original owner's access intact.
		deal_owner = overrides.pop("deal_owner", self.user)
		doc = frappe.get_doc(
			{
				"doctype": "CRM Deal",
				"pipeline": self.pipeline.name,
				"status": self.statuses["Open"],
				"deal_owner": deal_owner,
				"currency": "USD",
				"expected_deal_value": 100,
				"expected_closure_date": "2040-02-10",
				"probability": 50,
			}
		).insert()
		doc.db_set(
			{
				"status": self.statuses[kind],
				"expected_deal_value": expected,
				"deal_value": value,
				"probability": probability,
				"exchange_rate": 1,
				"creation": "2040-02-10 12:00:00",
				**overrides,
			},
			update_modified=False,
		)
		return doc

	def metrics(self, **filters):
		result = aggregate_deal_metrics({"pipeline": self.pipeline.name, **filters})
		self.assertEqual(result["currency"], "USD")
		return {row.status: row for row in result["stages"]}

	def coassign_to_actor(self, deal):
		"""Keep a non-owner assignment through the supported owner-edit lifecycle."""
		owner = deal.deal_owner
		assignment = frappe.get_doc(
			{
				"doctype": "ToDo",
				"reference_type": "CRM Deal",
				"reference_name": deal.name,
				"allocated_to": self.user,
				"description": "Metrics co-assignment",
				"status": "Open",
			}
		).insert()
		# ToDo.after_insert deliberately makes its assignee the current owner.
		# A normal owner edit retains the other open assignments. Do not bypass
		# either lifecycle with db_set, or accidentally test owner access instead.
		deal.reload()
		self.assertEqual(deal.deal_owner, self.user)
		deal.deal_owner = owner
		deal.save()
		self.assertEqual(deal.reload().deal_owner, owner)
		assignment.reload()
		self.assertEqual((assignment.allocated_to, assignment.status), (self.user, "Open"))
		self.assertFalse(
			frappe.db.exists(
				"DocShare", {"share_doctype": "CRM Deal", "share_name": deal.name, "user": self.user}
			)
		)

	def test_heterogeneous_values_and_per_deal_probability_reconcile(self):
		self.deal(expected=100, value=10, probability=80)
		self.deal(expected=0, value=900, probability=20)
		row = self.metrics()[self.statuses["Ongoing"]]
		self.assertEqual(row.count, 2)
		self.assertEqual(row.commercial_value, 1000)  # Previous MAX(SUMs) returned 910.
		self.assertEqual(row.open_expected_value, 1000)
		self.assertEqual(row.weighted_forecast, 260)  # Stage-level 50% returned 500.

	def test_lost_won_and_explicit_zero_do_not_inflate_open_forecast(self):
		self.deal("Lost", expected=9000, probability=99)
		self.deal("Won", expected=100, value=800, probability=99, closed_date="2040-02-15")
		self.deal("Open", expected=1000, probability=0)
		self.deal("On Hold", expected=200, probability=25)
		metrics = self.metrics()
		self.assertEqual(metrics[self.statuses["Lost"]].weighted_forecast, 0)
		self.assertEqual(metrics[self.statuses["Won"]].weighted_forecast, 0)
		self.assertEqual(metrics[self.statuses["Won"]].won_value, 800)
		self.assertEqual(metrics[self.statuses["Open"]].weighted_forecast, 0)
		self.assertEqual(metrics[self.statuses["On Hold"]].weighted_forecast, 50)
		chart = get_forecasted_revenue("2040-02-01", "2040-02-29", self.user)
		self.assertEqual(months(chart), [{"month": "2040-02-01", "forecasted": 50, "actual": 800}])

	def test_forecast_honours_both_period_bounds_and_won_closed_date(self):
		self.deal(expected=100, probability=50, expected_closure_date="2040-02-29")
		self.deal(expected=10000, expected_closure_date="2040-01-31")
		self.deal(expected=10000, expected_closure_date="2040-03-01")
		self.deal("Won", value=700, closed_date="2040-02-29", expected_closure_date="2040-03-10")
		self.deal("Won", value=9000, closed_date="2040-03-01", expected_closure_date="2040-02-10")
		chart = get_forecasted_revenue("2040-02-01", "2040-02-29", self.user)
		self.assertEqual(months(chart), [{"month": "2040-02-01", "forecasted": 50, "actual": 700}])

	def test_foreign_currency_is_converted_and_missing_rate_is_explicit(self):
		self.deal(expected=200, currency="MXN", exchange_rate=0.05)
		self.deal(expected=10000, currency="MXN", exchange_rate=0)
		row = self.metrics()[self.statuses["Ongoing"]]
		self.assertEqual(row.commercial_value, 10)
		self.assertEqual(row.weighted_forecast, 5)
		self.assertEqual(row.missing_exchange_rate_count, 1)
		chart = get_forecasted_revenue("2040-02-01", "2040-02-29", self.user)
		self.assertEqual(chart["missing_exchange_rate_count"], 1)
		self.assertEqual(chart["data"][0]["forecasted"], 5)

	def test_funnel_end_date_includes_entire_day_and_preserves_history(self):
		self.deal("Open", creation="2040-02-29 23:59:59")
		self.deal("On Hold", creation="2040-03-01 00:00:00")
		historical = self.deal("Ongoing")
		self.pipeline.stages[1].archived = 1
		self.pipeline.save()
		stale = self.deal("Open")
		stale.db_set("status", f"Missing {self.key}", update_modified=False)
		result = get_pipeline_funnel("2040-02-01", "2040-02-29", {"pipeline": self.pipeline.name})
		counts = {row["stage"]: row["count"] for row in result["stages"]}
		self.assertEqual(result["total"], 3)
		self.assertEqual(counts[self.statuses["Open"]], 1)
		self.assertEqual(counts[self.statuses["On Hold"]], 0)
		self.assertEqual(result["historical_stages"][0]["stage"], historical.status)
		self.assertEqual(result["unclassified_stages"][0]["count"], 1)
		self.assertEqual(self.metrics()[historical.status].weighted_forecast, 0)

	def test_totals_cover_rows_beyond_list_pagination(self):
		for _ in range(51):
			self.deal(expected=100, probability=50)
		page = frappe.get_list("CRM Deal", filters={"pipeline": self.pipeline.name}, page_length=50)
		self.assertEqual(len(page), 50)
		row = self.metrics()[self.statuses["Ongoing"]]
		self.assertEqual(row.count, 51)
		self.assertEqual(row.commercial_value, 5100)
		self.assertEqual(row.weighted_forecast, 2550)

	def test_restricted_actor_cannot_expand_metrics_with_another_owner_filter(self):
		self.deal(expected=100)
		unrelated = self.deal(expected=9000, deal_owner="Administrator")
		self.assertFalse(
			frappe.db.exists(
				"DocShare", {"share_doctype": "CRM Deal", "share_name": unrelated.name, "user": self.user}
			)
		)
		self.assertFalse(
			frappe.db.exists(
				"ToDo",
				{"reference_type": "CRM Deal", "reference_name": unrelated.name, "allocated_to": self.user},
			)
		)
		frappe.set_user(self.user)
		self.assertEqual(self.metrics()[self.statuses["Ongoing"]].commercial_value, 100)
		self.assertEqual(self.metrics(deal_owner="Administrator"), {})
		self.assertEqual(get_forecasted_revenue("2040-02-01", "2040-02-29", "Administrator")["data"], [])
		self.assertEqual(
			get_pipeline_funnel("2040-02-01", "2040-02-29", {"pipeline": self.pipeline.name})["total"], 1
		)

	def test_assigned_deal_is_included_in_both_list_metrics_and_dashboard_chart(self):
		owned = self.deal(expected=100)
		assigned = self.deal(expected=800, deal_owner="Administrator")
		self.deal(expected=9000, deal_owner="Administrator")
		self.coassign_to_actor(assigned)
		frappe.set_user(self.user)
		self.assertEqual(
			set(frappe.get_list("CRM Deal", filters={"pipeline": self.pipeline.name}, pluck="name")),
			{owned.name, assigned.name},
		)
		row = self.metrics()[self.statuses["Ongoing"]]
		self.assertEqual(row.count, 2)
		self.assertEqual(row.weighted_forecast, 450)
		filtered = self.metrics(deal_owner="Administrator")[self.statuses["Ongoing"]]
		self.assertEqual((filtered.count, filtered.weighted_forecast), (1, 400))
		chart = get_chart("forecasted_revenue", "axis", "2040-02-01", "2040-02-29")
		self.assertEqual(chart["data"][0]["forecasted"], 450)
		chart = get_chart("forecasted_revenue", "axis", "2040-02-01", "2040-02-29", "Administrator")
		self.assertEqual(chart["data"][0]["forecasted"], 400)

	def test_owner_share_cannot_bypass_pipeline_restriction_in_metrics(self):
		deal = self.deal(expected=9000)
		self.assertTrue(
			frappe.db.exists(
				"DocShare", {"share_doctype": "CRM Deal", "share_name": deal.name, "user": self.user}
			)
		)
		self.pipeline.append("roles", {"role": "System Manager"})
		self.pipeline.save()
		frappe.set_user(self.user)
		self.assertEqual(self.metrics(), {})
		self.assertEqual(get_chart("forecasted_revenue", "axis", "2040-02-01", "2040-02-29")["data"], [])
		funnel = get_pipeline_funnel("2040-02-01", "2040-02-29", {"pipeline": self.pipeline.name})
		self.assertEqual(funnel["total"], 0)
		self.assertEqual(funnel["stages"], [])
		self.assertEqual(funnel["unclassified_stages"], [])

	def test_all_pipeline_history_does_not_merge_an_archived_stage_with_an_active_twin(self):
		self.deal("Ongoing")
		self.pipeline.stages[1].archived = 1
		self.pipeline.save()
		other = frappe.get_doc(
			{
				"doctype": "CRM Pipeline",
				"pipeline_name": f"Other {self.key}",
				"probability_policy": "Manual",
				"stages": [{"status": self.statuses["Ongoing"], "probability": 50}],
			}
		).insert()
		active = self.deal("Open")
		active.db_set({"pipeline": other.name, "status": self.statuses["Ongoing"]}, update_modified=False)
		result = get_pipeline_funnel("2040-02-01", "2040-02-29", {"deal_owner": self.user})
		historical = [row for row in result["historical_stages"] if row["pipeline"] == self.pipeline.name]
		current = [row for row in result["stages"] if row["pipeline"] == other.name]
		self.assertEqual(historical[0]["count"], 1)
		self.assertEqual(current[0]["count"], 1)
		self.assertEqual(result["total"], 2)

	def test_dashboard_averages_use_per_record_money_and_count_unpriced_deals(self):
		self.deal(expected=100, value=10, probability=0)
		self.deal(expected=0, value=900, probability=100)
		self.deal("On Hold", expected=0, value=0)
		self.deal("Open", expected=200, currency="MXN", exchange_rate=0.05)
		self.deal(expected=99999, currency="MXN", exchange_rate=0)
		self.deal("Won", expected=100, value=800, closed_date="2040-02-29")
		self.deal("Won", expected=600, value=0, closed_date="2040-02-29")
		self.deal("Lost", expected=9000, probability=100)
		current = get_average_ongoing_deal_value("2040-02-01", "2040-02-29", self.user)
		# (100 + 900 + 10) / 3 priced open amounts; the unpriced On Hold deal is named, not averaged.
		self.assertAlmostEqual(current["value"], 1010 / 3)
		self.assertEqual(current["sample_count"], 3)
		self.assertEqual(current["unpriced_count"], 1)
		self.assertIn("without an amount", current["metric_note"])
		self.assertEqual(current["missing_exchange_rate_count"], 1)
		self.assertIn("Excluded 1", current["metric_note"])
		self.assertEqual(current["deltaSuffix"], " USD")
		won = get_average_won_deal_value("2040-02-01", "2040-02-29", self.user)
		self.assertEqual(won["value"], 700)
		self.assertEqual(won["sample_count"], 2)
		combined = get_average_deal_value("2040-02-01", "2040-02-29", self.user)
		self.assertAlmostEqual(combined["value"], 2410 / 5)
		self.assertEqual(combined["sample_count"], 5)
		# Grouped charts cover every record, including Lost, but expose it as recorded commercial value.
		for chart in (get_deals_by_territory, get_deals_by_salesperson):
			result = chart("2040-02-01", "2040-02-29", self.user)
			self.assertEqual(sum(row.deals for row in result["data"]), 8)
			self.assertEqual(sum(row.value or 0 for row in result["data"]), 11410)
			self.assertEqual(sum(row.open_expected_value or 0 for row in result["data"]), 1010)
			self.assertEqual(sum(row.weighted_forecast or 0 for row in result["data"]), 905)
			self.assertEqual(sum(row.won_value or 0 for row in result["data"]), 1400)
			self.assertEqual(result["missing_exchange_rate_count"], 1)
			self.assertIn("not forecast", result["metric_note"])

	def test_missing_rates_are_unavailable_instead_of_an_invented_zero(self):
		self.deal(currency="MXN", exchange_rate=0)
		result = get_average_ongoing_deal_value("2040-02-01", "2040-02-29", self.user)
		self.assertTrue(result["unavailable"])
		self.assertEqual(result["sample_count"], 0)
		self.assertIn("Excluded 1", result["reason"])
		group = get_deals_by_salesperson("2040-02-01", "2040-02-29", self.user)["data"][0]
		self.assertIsNone(group.value)
		self.assertEqual(group.deals, 1)
		forecast = get_forecasted_revenue("2040-02-01", "2040-02-29", self.user)
		self.assertIsNone(forecast["data"][0]["forecasted"])
		self.assertEqual(forecast["missing_exchange_rate_count"], 1)

	def test_previous_window_has_equal_inclusive_length_and_wins_use_closure(self):
		self.deal(expected=100, creation="2040-02-03 00:00:00")
		self.deal(expected=300, creation="2040-02-04 23:59:59")
		self.deal(expected=10000, creation="2040-02-05 00:00:00")
		self.deal(expected=50, creation="2040-02-01 00:00:00")
		self.deal(expected=150, creation="2040-02-02 23:59:59")
		self.deal(expected=99999, creation="2040-01-31 23:59:59")
		result = get_average_ongoing_deal_value("2040-02-03", "2040-02-04", self.user)
		self.assertEqual(result["value"], 200)
		self.assertEqual(result["delta"], 100)
		self.assertEqual(result["previous_sample_count"], 2)
		self.assertEqual(get_ongoing_deals("2040-02-03", "2040-02-04", self.user)["delta"], 0)
		self.deal("Won", value=700, creation="2040-01-01", closed_date="2040-02-04")
		self.deal("Won", value=9000, creation="2040-02-03", closed_date="2040-02-05")
		won = get_average_won_deal_value("2040-02-03", "2040-02-04", self.user)
		self.assertEqual(won["value"], 700)
		self.assertEqual(won["date_basis"], "closed_date")

	def test_stage_charts_preserve_lost_hidden_unclassified_and_pipeline_identity(self):
		self.deal("Ongoing", expected=99999)
		self.deal("Lost", expected=9000)
		self.deal("Won", value=800, closed_date="2040-02-10")
		self.deal("On Hold", expected=500)
		frappe.db.set_value("CRM Deal Status", self.statuses["On Hold"], "hidden", 1)
		self.pipeline.stages[1].archived = 1
		self.pipeline.save()
		other = frappe.get_doc(
			{
				"doctype": "CRM Pipeline",
				"pipeline_name": f"Other dashboard {self.key}",
				"probability_policy": "Manual",
				"stages": [{"status": self.statuses["Ongoing"], "probability": 50}],
			}
		).insert()
		self.deal("Ongoing", expected=100, pipeline=other.name)
		stale = self.deal("Open")
		stale.db_set("status", f"Missing {self.key}", update_modified=False)
		self.deal("Open", creation="2040-03-01 00:00:00")
		for chart in (get_deals_by_stage_axis, get_deals_by_stage_donut):
			rows = chart("2040-02-01", "2040-02-29", self.user)["data"]
			self.assertEqual(sum(row["count"] for row in rows), 6)
			self.assertEqual(len({row["stage"] for row in rows}), 6)
			twins = [row for row in rows if row["status"] == self.statuses["Ongoing"]]
			self.assertEqual(len(twins), 2)
			self.assertEqual({row["pipeline"] for row in twins}, {self.pipeline.name, other.name})
			self.assertEqual(sum(row["count"] for row in rows if row.get("hidden")), 2)
			self.assertEqual(sum(row["count"] for row in rows if row["status_type"] == "Unknown"), 1)
		self.assertEqual(get_ongoing_deals("2040-02-01", "2040-02-29", self.user)["value"], 1)
		self.assertEqual(get_average_ongoing_deal_value("2040-02-01", "2040-02-29", self.user)["value"], 100)

	def test_lead_conversion_uses_one_cohort_despite_unrelated_repeated_deal_transitions(self):
		for converted, creation in ((1, "2040-02-29 23:59:59"), (0, "2040-02-10"), (1, "2040-03-01")):
			lead = frappe.get_doc(
				{
					"doctype": "CRM Lead",
					"first_name": f"Cohort {self.key}",
					"lead_owner": self.user,
					"pipeline": self.pipeline.name,
				}
			).insert()
			lead.db_set({"converted": converted, "creation": creation}, update_modified=False)
		deal = self.deal()
		for _ in range(3):
			frappe.get_doc(
				{
					"doctype": "CRM Status Change Log",
					"parent": deal.name,
					"parenttype": "CRM Deal",
					"parentfield": "status_change_log",
					"to": self.statuses["Ongoing"],
					"from": self.statuses["Open"],
					"from_date": "2040-02-10 12:00:00",
					"to_date": "2040-02-10 13:00:00",
				}
			).insert()
		result = get_funnel_conversion("2040-02-01", "2040-02-29", self.user)
		self.assertEqual(
			result["data"], [{"stage": "Leads", "count": 2}, {"stage": "Converted leads", "count": 1}]
		)
		self.assertEqual(result["conversion"], 50)

	def test_dashboard_entry_points_include_assignments_but_cannot_expand_actor_scope(self):
		self.deal(expected=100)
		assigned = self.deal(expected=800, deal_owner="Administrator")
		self.deal(expected=99999, deal_owner="Administrator")
		self.coassign_to_actor(assigned)
		frappe.set_user(self.user)
		for chart_name in ("average_deal_value", "average_ongoing_deal_value"):
			self.assertEqual(get_chart(chart_name, "number", "2040-02-01", "2040-02-29")["value"], 450)
			self.assertEqual(
				get_chart(chart_name, "number", "2040-02-01", "2040-02-29", "Administrator")["value"], 800
			)
		for chart_name in ("deals_by_stage_axis", "deals_by_stage_donut"):
			self.assertEqual(
				sum(
					row["count"] for row in get_chart(chart_name, "axis", "2040-02-01", "2040-02-29")["data"]
				),
				2,
			)
			self.assertEqual(
				sum(
					row["count"]
					for row in get_chart(chart_name, "axis", "2040-02-01", "2040-02-29", "Administrator")[
						"data"
					]
				),
				1,
			)
		self.assertEqual(
			sum(
				row.deals
				for row in get_chart("deals_by_salesperson", "axis", "2040-02-01", "2040-02-29")["data"]
			),
			2,
		)

	def test_history_counts_require_native_child_field_read_permission(self):
		# Native insertion records an open interval with `from`, not a completed
		# transition with `to`. Create the event through the owning controller;
		# the general metrics helper's legacy db_set fixture has no such event.
		deal = (
			frappe.get_doc(
				{
					"doctype": "CRM Deal",
					"pipeline": self.pipeline.name,
					"status": self.statuses["Ongoing"],
					"deal_owner": self.user,
					"currency": "USD",
					"expected_deal_value": 100,
					"expected_closure_date": "2040-02-10",
					"probability": 50,
				}
			)
			.insert()
			.reload()
		)
		self.assertFalse(any(row.to for row in deal.status_change_log))
		deal.status = self.statuses["Open"]
		deal.save()
		# Date only the synthetic parent for this existing cohort-based query.
		deal.db_set("creation", "2040-02-10 12:00:00", update_modified=False)
		transitions = [row for row in deal.reload().status_change_log if row.to]
		self.assertEqual(
			[(row.get("from"), row.to) for row in transitions],
			[(self.statuses["Ongoing"], self.statuses["Open"])],
		)
		frappe.set_user(self.user)
		self.assertEqual(
			get_deal_status_change_counts("2040-02-01", "2040-02-29"),
			[{"stage": self.statuses["Open"], "count": 1}],
		)
		for property_name, value, property_type in (("permlevel", 1, "Int"), ("mask", 1, "Check")):
			with self.subTest(property=property_name):
				frappe.set_user("Administrator")
				frappe.db.savepoint("metrics_history_field")
				try:
					make_property_setter("CRM Status Change Log", "to", property_name, value, property_type)
					frappe.clear_cache(doctype="CRM Status Change Log")
					frappe.set_user(self.user)
					with self.assertRaises(frappe.PermissionError):
						get_deal_status_change_counts("2040-02-01", "2040-02-29")
				finally:
					frappe.set_user("Administrator")
					frappe.db.rollback(save_point="metrics_history_field")
					frappe.clear_cache(doctype="CRM Status Change Log")

	# ── Metric contract v2 (docs/CRM_METRIC_CONTRACT.md) ─────────────────────

	def reconciliation_fixture(self):
		"""One small mixed dataset every surface must agree on."""
		self.deal("Open", expected=1000, probability=10)
		self.deal("Ongoing", expected=0, value=500, probability=40)
		self.deal("On Hold", expected=300)  # probability 50
		self.deal("Won", expected=100, value=800, closed_date="2040-02-20")
		self.deal("Lost", expected=7000, probability=90)
		self.deal("Ongoing", expected=400, currency="MXN", exchange_rate=0.05)  # 20 USD

	def test_list_board_funnel_report_dashboard_and_records_reconcile(self):
		self.reconciliation_fixture()
		open_expected, weighted, won = 1000 + 500 + 300 + 20, 100 + 200 + 150 + 10, 800
		# List summary strip and board column totals: one call, per status.
		rows = self.metrics()
		self.assertEqual(sum(row.count for row in rows.values()), 6)
		self.assertEqual(sum(row.open_expected_value for row in rows.values()), open_expected)
		self.assertEqual(sum(row.weighted_forecast for row in rows.values()), weighted)
		self.assertEqual(sum(row.won_value for row in rows.values()), won)
		# Lost adds nothing to the forecast, wherever it is read.
		self.assertEqual(rows[self.statuses["Lost"]].weighted_forecast, 0)
		self.assertEqual(rows[self.statuses["Lost"]].open_expected_value, 0)
		# Funnel: same deals, same stages.
		funnel = get_pipeline_funnel("2040-02-01", "2040-02-29", {"pipeline": self.pipeline.name})
		self.assertEqual(funnel["total"], 6)
		self.assertEqual((funnel["won"], funnel["lost"]), (1, 1))
		counts = {row["status"]: row["count"] for row in funnel["stages"]}
		for status, row in rows.items():
			self.assertEqual(counts[status], row.count)
		# Report: the same contract sums.
		report = get_report(
			{"from_date": "2040-02-01", "to_date": "2040-02-29", "pipeline": self.pipeline.name}
		)["summary"]
		self.assertEqual(report["deals"], 6)
		self.assertEqual(report["open_expected_value"], open_expected)
		self.assertEqual(report["weighted_forecast"], weighted)
		self.assertEqual(report["won_value"], won)
		self.assertEqual((report["won"], report["lost"]), (1, 1))
		# Dashboard: grouped values and the forecast chart.
		grouped = get_deals_by_salesperson("2040-02-01", "2040-02-29", self.user)["data"]
		self.assertEqual(sum(row.weighted_forecast or 0 for row in grouped), weighted)
		self.assertEqual(sum(row.won_value or 0 for row in grouped), won)
		self.assertEqual(get_ongoing_deals("2040-02-01", "2040-02-29", self.user)["value"], 4)
		chart = get_forecasted_revenue("2040-02-01", "2040-02-29", self.user)
		self.assertEqual(months(chart), [{"month": "2040-02-01", "forecasted": weighted, "actual": won}])
		# Per deal (rows, Deal 360): base-currency amounts add up to the same totals.
		names = frappe.get_all("CRM Deal", filters={"pipeline": self.pipeline.name}, pluck="name")
		per_deal = stages.deal_amounts(names, in_deal_currency=False)
		self.assertEqual(len(per_deal), 6)
		self.assertEqual(sum(row.weighted_forecast for row in per_deal.values()), weighted)
		self.assertEqual(sum(row.open_expected_value for row in per_deal.values()), open_expected)

	def test_per_deal_amounts_are_in_the_deal_currency_and_outcome_aware(self):
		mxn = self.deal("Ongoing", expected=400, currency="MXN", exchange_rate=0.05, probability=50)
		lost = self.deal("Lost", expected=7000, probability=90)
		won = self.deal("Won", expected=100, value=800, closed_date="2040-02-20")
		result = get_deal_amounts([mxn.name, lost.name, won.name])
		self.assertEqual(result["contract"]["version"], stages.METRIC_CONTRACT_VERSION)
		deals = result["deals"]
		self.assertEqual(deals[mxn.name].currency, "MXN")
		self.assertEqual(deals[mxn.name].expected_value, 400)
		self.assertEqual(deals[mxn.name].weighted_forecast, 200)
		self.assertTrue(deals[mxn.name].open)
		self.assertEqual(deals[lost.name].weighted_forecast, 0)
		self.assertFalse(deals[lost.name].open)
		self.assertEqual(deals[won.name].commercial_value, 800)
		self.assertEqual(deals[won.name].won_value, 800)

	def test_outlier_is_flagged_counted_and_never_summed_or_averaged(self):
		self.deal(expected=100)
		self.deal(expected=300)
		huge = self.deal(expected=100_000_000)
		frappe.flags.crm_metric_outlier_threshold = 50_000
		row = self.metrics()[self.statuses["Ongoing"]]
		self.assertEqual(row.count, 3)
		self.assertEqual(row.commercial_value, 400)
		self.assertEqual(row.weighted_forecast, 200)
		self.assertEqual(row.outlier_count, 1)
		self.assertEqual(row.outlier_value, 100_000_000)
		average = get_average_deal_value("2040-02-01", "2040-02-29", self.user)
		self.assertEqual(average["value"], 200)
		self.assertEqual(average["sample_count"], 2)
		self.assertEqual(average["outlier_count"], 1)
		self.assertIn("unusually large", average["metric_note"])
		per_deal = get_deal_amounts([huge.name])["deals"][huge.name]
		self.assertTrue(per_deal.outlier)
		self.assertIsNone(per_deal.commercial_value)
		self.assertEqual(per_deal.size, 100_000_000)
		self.assertEqual(
			aggregate_deal_metrics({"pipeline": self.pipeline.name})["contract"]["outlier_threshold"], 50_000
		)
		rows = [{"name": huge.name}]
		enrich("CRM Deal", rows, {WEIGHTED})
		self.assertIsNone(rows[0][WEIGHTED])

	def test_outlier_threshold_is_100x_the_nearest_rank_p95_of_the_tenant(self):
		frappe.flags.pop("crm_metric_outlier_threshold", None)
		frappe.cache.delete_value(stages.OUTLIER_CACHE_KEY)
		for amount in range(1, 31):
			self.deal(expected=amount * 10)
		sizes = sorted(
			max(row.expected_deal_value or 0, row.deal_value or 0)
			* (1 if (row.currency or "USD") == "USD" else (row.exchange_rate or 0))
			for row in frappe.get_all(
				"CRM Deal", fields=["expected_deal_value", "deal_value", "currency", "exchange_rate"]
			)
		)
		sizes = [size for size in sizes if size > 0]
		expected = sizes[-(-len(sizes) * 95 // 100) - 1] * stages.OUTLIER_FACTOR
		self.assertAlmostEqual(stages.outlier_threshold(), expected)
		# Cached: a new deal does not move it until the cache expires.
		self.deal(expected=10**9)
		self.assertAlmostEqual(stages.outlier_threshold(), expected)
		frappe.cache.delete_value(stages.OUTLIER_CACHE_KEY)

	def test_forecast_chart_has_one_category_per_month_of_the_period(self):
		self.deal(expected=100, probability=50, expected_closure_date="2040-02-10")
		chart = get_forecasted_revenue("2040-01-20", "2040-03-05", self.user)
		self.assertEqual(chart["xAxis"]["type"], "category")
		self.assertEqual(chart["xAxis"]["key"], "label")
		self.assertEqual(
			months(chart),
			[
				{"month": "2040-01-01", "forecasted": 0, "actual": 0},
				{"month": "2040-02-01", "forecasted": 50, "actual": 0},
				{"month": "2040-03-01", "forecasted": 0, "actual": 0},
			],
		)
		self.assertTrue(all(row["label"] for row in chart["data"]))

	def test_lost_deal_weighted_column_is_zero_in_the_list(self):
		lost = self.deal("Lost", expected=7000, probability=90)
		open_deal = self.deal(expected=1000, probability=25)
		rows = [{"name": lost.name}, {"name": open_deal.name}]
		enrich("CRM Deal", rows, {WEIGHTED})
		self.assertEqual(rows[0][WEIGHTED], frappe.utils.fmt_money(0, currency="USD"))
		self.assertEqual(rows[1][WEIGHTED], frappe.utils.fmt_money(250, currency="USD"))

	def test_invoiced_and_collected_come_from_erp_documents(self):
		if not (
			frappe.db.exists("DocType", "Sales Invoice") and frappe.db.has_column("Sales Invoice", "crm_deal")
		):
			self.skipTest("ERP invoices are not linked to deals on this site")
		deal = self.deal("Won", value=800, closed_date="2040-02-20")
		other = self.deal("Won", value=50, closed_date="2040-02-21")
		company = frappe.db.get_value("Company", {"default_currency": "USD"}, "name")
		if not company:
			self.skipTest("No company in the CRM base currency")
		for crm_deal, grand_total, outstanding in ((deal, 500, 200), (deal, 300, 0), (other, 50, 50)):
			frappe.get_doc(
				{
					"doctype": "Sales Invoice",
					"company": company,
					"currency": "USD",
					"party_account_currency": "USD",
					"conversion_rate": 1,
					"crm_deal": crm_deal.name,
					"docstatus": 1,
					"base_grand_total": grand_total,
					"grand_total": grand_total,
					"outstanding_amount": outstanding,
					"customer": "_metrics",
					"posting_date": "2040-02-20",
				}
			).db_insert()
		amounts = get_deal_amounts([deal.name])["deals"][deal.name]
		self.assertEqual(amounts.invoiced_value, 800)
		self.assertEqual(amounts.collected_value, 600)
		# A page reads only its own deals' invoices, and each deal keeps its own amounts.
		both = get_deal_amounts([deal.name, other.name])["deals"]
		self.assertEqual((both[deal.name].invoiced_value, both[deal.name].collected_value), (800, 600))
		self.assertEqual((both[other.name].invoiced_value, both[other.name].collected_value), (50, 0))
		row = self.metrics()[self.statuses["Won"]]
		self.assertEqual((row.invoiced_value, row.collected_value), (850, 600))


class TestSalesReports(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		frappe.db.savepoint("sales_report_fixture")
		self.addCleanup(self.restore_fixture)
		self.key = frappe.generate_hash(length=8)
		self.actor = f"reports-{self.key}@example.invalid"
		frappe.get_doc(
			{
				"doctype": "User",
				"email": self.actor,
				"first_name": "Reports",
				"send_welcome_email": 0,
				"roles": [{"role": "Sales User"}],
			}
		).insert()
		self.statuses = {}
		for index, kind in enumerate(("Open", "Won", "Lost")):
			self.statuses[kind] = (
				frappe.get_doc(
					{
						"doctype": "CRM Deal Status",
						"deal_status": f"Report {kind} {self.key}",
						"type": kind,
						"position": index + 1,
						"probability": 50,
					}
				)
				.insert()
				.name
			)
		self.pipeline = frappe.get_doc(
			{
				"doctype": "CRM Pipeline",
				"pipeline_name": f"Reports {self.key}",
				"currency": "USD",
				"probability_policy": "Manual",
				"stages": [{"status": name, "probability": 50} for name in self.statuses.values()],
			}
		).insert()
		frappe.db.set_single_value("FCRM Settings", "currency", "USD")
		self.filters = {"pipeline": self.pipeline.name, "from_date": today(), "to_date": today()}

	def tearDown(self):
		frappe.set_user("Administrator")
		super().tearDown()

	def restore_fixture(self):
		frappe.set_user("Administrator")
		try:
			frappe.db.rollback(save_point="sales_report_fixture")
		finally:
			for doctype in ("CRM Deal", "CRM Status Change Log"):
				frappe.clear_cache(doctype=doctype)

	def test_history_table_requires_current_parent_field_read_level(self):
		self.deal()
		frappe.set_user(self.actor)
		self.assertEqual(get_report(self.filters)["summary"]["deals"], 1)
		frappe.set_user("Administrator")
		make_property_setter("CRM Deal", "status_change_log", "permlevel", 1, "Int")
		frappe.clear_cache(doctype="CRM Deal")
		frappe.set_user(self.actor)
		with self.assertRaises(frappe.PermissionError):
			get_report(self.filters)

	def test_history_aggregate_cannot_reveal_restricted_child_fields(self):
		self.deal()
		for property_name, value, property_type in (("permlevel", 1, "Int"), ("mask", 1, "Check")):
			with self.subTest(property=property_name):
				frappe.set_user("Administrator")
				make_property_setter(
					"CRM Status Change Log", "from_date", property_name, value, property_type
				)
				frappe.clear_cache(doctype="CRM Status Change Log")
				frappe.set_user(self.actor)
				with self.assertRaises(frappe.PermissionError):
					get_report(self.filters)
				frappe.set_user("Administrator")
				make_property_setter("CRM Status Change Log", "from_date", property_name, 0, property_type)
				frappe.clear_cache(doctype="CRM Status Change Log")

	def deal(self, kind="Open", owner=None):
		doc = frappe.get_doc(
			{
				"doctype": "CRM Deal",
				"deal_name": f"Report {self.key}",
				"deal_owner": owner or self.actor,
				"pipeline": self.pipeline.name,
				"status": self.statuses["Open"],
				"currency": "USD",
				"expected_deal_value": 100,
				"probability": 50,
			}
		).insert()
		if kind != "Open":
			doc.db_set("status", self.statuses[kind], update_modified=False)
		return doc

	def lead(self, converted=False):
		doc = frappe.get_doc(
			{
				"doctype": "CRM Lead",
				"first_name": f"Report {self.key}",
				"lead_owner": self.actor,
				"pipeline": self.pipeline.name,
			}
		).insert()
		if converted:
			doc.db_set("converted", 1, update_modified=False)
		return doc

	def test_cohorts_and_closed_denominator_are_independent(self):
		self.lead(True)
		self.lead()
		self.deal("Won")
		self.deal("Lost")
		self.deal()
		result = get_report(self.filters)
		self.assertEqual(result["summary"]["conversion_percent"], 50)
		self.assertEqual(result["summary"]["closed_win_percent"], 50)
		self.assertEqual(result["summary"]["deals"], 3)
		self.assertEqual(result["summary"]["weighted_forecast"], 50)
		self.assertEqual(sum(row.count for row in result["stages"]), 3)
		self.assertEqual(result["sources"][0]["source"], "")
		self.assertEqual(result["sources"][0]["converted_leads"], 1)
		self.assertEqual(get_records(self.filters, "deals", {"outcome": "Won"})["total"], 1)

	def test_owner_filter_never_expands_native_record_scope(self):
		own = self.deal()
		hidden = self.deal(owner="Administrator")
		frappe.set_user(self.actor)
		self.assertFalse(frappe.has_permission("CRM Deal", "read", hidden))
		self.assertEqual(get_report(self.filters)["summary"]["deals"], 1)
		self.assertEqual([row.name for row in get_records(self.filters)["items"]], [own.name])
		self.assertEqual(get_report({**self.filters, "owner": "Administrator"})["summary"]["deals"], 0)
		self.assertEqual(get_records(self.filters, bucket={"owner": "Administrator"})["total"], 0)

	def test_site_day_bounds_and_missing_history_remain_explicit(self):
		included = self.deal()
		included.db_set("creation", today() + " 23:59:59", update_modified=False)
		excluded = self.deal()
		excluded.db_set("creation", str(add_days(today(), 1)) + " 00:00:00", update_modified=False)
		frappe.db.delete("CRM Status Change Log", {"parent": included.name, "parenttype": "CRM Deal"})
		result = get_report(self.filters)
		self.assertEqual(result["summary"]["deals"], 1)
		self.assertEqual(result["stages"][0].approximate_count, 1)
		self.assertEqual(result["stages"][0].average_age_days, 0)

	def test_task_workload_requires_visible_parent_and_reconciles(self):
		visible, hidden = self.deal(), self.deal(owner="Administrator")
		for doc in (visible, hidden):
			frappe.get_doc(
				{
					"doctype": "CRM Task",
					"title": f"Due {self.key}",
					"status": "Todo",
					"assigned_to": self.actor,
					"reference_doctype": "CRM Deal",
					"reference_docname": doc.name,
					"due_date": str(add_days(today(), -1)) + " 10:00:00",
				}
			).insert()
		frappe.set_user(self.actor)
		self.assertFalse(frappe.has_permission("CRM Deal", "read", hidden))
		result = get_report(self.filters)
		row = next(row for row in result["owners"] if row["owner"] == self.actor)
		self.assertEqual(row["overdue_tasks"], 1)
		detail = get_records(self.filters, "tasks", {"owner": self.actor, "task_state": "overdue"})
		self.assertEqual(detail["total"], 1)
		self.assertEqual(detail["items"][0].reference_docname, visible.name)

	def test_page_count_covers_all_matching_records(self):
		for _ in range(51):
			self.deal()
		first = get_records(self.filters)
		last = get_records(self.filters, offset=first["next_offset"])
		self.assertEqual(first["total"], 51)
		self.assertTrue(first["has_more"])
		self.assertEqual(len(first["items"]), 50)
		self.assertEqual(len(last["items"]), 1)
		self.assertFalse(last["has_more"])
		self.assertEqual(get_report(self.filters)["summary"]["deals"], 51)

	def test_malformed_filters_and_inapplicable_buckets_fail(self):
		for filters in (
			{"ignore_permissions": 1},
			{"owner": ["like", "%"]},
			{"from_date": "2040-02-02", "to_date": "2040-02-01"},
		):
			with self.assertRaises(frappe.ValidationError):
				get_report(filters)
		with self.assertRaises(frappe.ValidationError):
			get_records(self.filters, "tasks", {"source": "x"})

	def test_legacy_dashboard_cannot_disclose_other_owner_records(self):
		from crm.api import dashboard

		self.deal()
		hidden = self.deal(owner="Administrator")
		self.lead()
		frappe.set_user(self.actor)
		self.assertFalse(frappe.has_permission("CRM Deal", "read", hidden))
		for method in (dashboard.get_ongoing_deals, dashboard.get_average_deal_value):
			self.assertEqual(method(today(), today(), "Administrator")["value"], 0)
		for method in (
			dashboard.get_deals_by_source,
			dashboard.get_deals_by_territory,
			dashboard.get_deals_by_salesperson,
			dashboard.get_leads_by_source,
			dashboard.get_sales_trend,
		):
			self.assertEqual(method(today(), today(), "Administrator")["data"], [])


def failing_card(ctx):
	raise RuntimeError("provider down")


def plain_card(ctx):
	return {"label": "Plain", "format": "count", "value": 3, "attention": None}


def refusing_card(ctx):
	frappe.throw("Ask for the plain permission.", frappe.PermissionError)


class TestResultadosPaths(TestCase):
	def test_board_lens_and_ticket_paths(self):
		for path in (
			"/crm/resultados",
			"/crm/resultados/",
			"/crm/resultados?periodo=mes&compara=anterior&tienda=T1",
			"/crm/resultados/documentos?tipo=ventas&periodo=hoy",
			"/crm/resultados/documento/Sales%20Invoice/ACC-SINV-2026-00001",
		):
			with self.subTest(path=path):
				self.assertTrue(is_resultados_path(path))

	def test_gate_rejects_other_and_external_paths(self):
		for path in (
			"/crm",
			"/crm/resultados-x",
			"/crm/resultados/otra",
			"/crm/resultados/documento/Sales Invoice",
			"//evil.invalid/crm/resultados",
			"https://evil.invalid/crm/resultados",
			"/crm/resultados\\evil",
			None,
		):
			with self.subTest(path=path):
				self.assertFalse(is_resultados_path(path))


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestResultadosQuery(TestCase):
	def test_unknown_values_fall_back_and_text_is_capped(self):
		q = resultados.query("year", "<b>", "  C1 ", "x" * 500)
		self.assertEqual((q["periodo"], q["compara"], q["empresa"]), ("mes", "anterior", "C1"))
		self.assertEqual(len(q["tienda"]), resultados.MAX_TEXT)

	def test_more_periods_and_a_range(self):
		for periodo in ("ayer", "mes_anterior"):
			self.assertEqual(resultados.query(periodo)["periodo"], periodo)
		q = resultados.query("rango", desde="2026-10-09", hasta="2026-09-20")
		self.assertEqual((q["periodo"], q["desde"], q["hasta"]), ("rango", "2026-09-20", "2026-10-09"))
		self.assertEqual(
			resultados.cache_key("a@x", "ventas", q, 1),
			"resultados:a@x:ventas:rango=2026-09-20..2026-10-09:anterior:::1",
		)
		# A range without both valid dates is Mes, never an error.
		for desde, hasta in (("2026-10-09", None), ("nope", "2026-10-01"), ("2026-13-45", "2026-10-01")):
			with self.subTest(desde=desde, hasta=hasta):
				q = resultados.query("rango", desde=desde, hasta=hasta)
				self.assertEqual(q["periodo"], "mes")
				self.assertNotIn("desde", q)

	def test_cache_key_names_user_card_query_and_generation(self):
		q = resultados.query("hoy", "anio", "C1", "T1")
		self.assertEqual(
			resultados.cache_key("a@x", "ventas", q, 7), "resultados:a@x:ventas:hoy:anio:C1:T1:7"
		)


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestResultadosVista(TestCase):
	"""The view Resultados opens on follows the user to every device: one user default each."""

	OTHER = "resultados-vista-other@example.invalid"

	def setUp(self):
		self.previous = frappe.session.user
		frappe.set_user("Administrator")
		self._forget()

	def tearDown(self):
		self._forget()
		frappe.set_user(self.previous)

	def _forget(self):
		for user in ("Administrator", self.OTHER):
			frappe.defaults.clear_user_default(resultados.VISTA_DEFAULT, user=user)

	def test_a_view_key_or_a_board_name_and_nothing_else(self):
		self.assertEqual(resultados.clean_vista(" ventas "), "ventas")
		self.assertEqual(resultados.clean_vista("a1b2c3d4e5"), "a1b2c3d4e5")
		for junk in (None, "", "<b>", "../x", "a b", 7, "x" * 141):
			with self.subTest(junk=junk):
				self.assertEqual(resultados.clean_vista(junk), "")

	def test_saved_per_user_and_returned_with_the_board(self):
		self.assertIsNone(resultados.saved_vista())
		self.assertEqual(resultados.save_vista("dinero"), {"vista": "dinero"})
		self.assertEqual(resultados.saved_vista("Administrator"), "dinero")
		self.assertIsNone(resultados.saved_vista(self.OTHER))
		providers = [("reparaciones", "crm.tests.test_reports.plain_card")]
		with patch.object(resultados, "_providers", return_value=providers):
			out = resultados.board(periodo="hoy")
			self.assertEqual(out["vista"], "dinero")
			self.assertIsInstance(out["tableros"], bool)
			# A card's own retry carries neither the scope nor the choice.
			self.assertIsNone(resultados.board(periodo="hoy", card="reparaciones")["vista"])
		self.assertEqual(resultados.save_vista(""), {"vista": None})
		self.assertIsNone(resultados.saved_vista())

	def test_a_guest_cannot_save(self):
		frappe.set_user("Guest")
		with self.assertRaises(frappe.AuthenticationError):
			resultados.save_vista("ventas")


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestResultadosBoard(TestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		# The fixtures live in Mercado's own test module. An older Mercado (the
		# pinned CI image carries one) has the app installed but not that module,
		# so ask the import, not the app list.
		try:
			from mercado.tests.test_resultados_cards import ensure_resultados_fixtures
		except ImportError:
			cls.has_mercado = False
			return
		cls.has_mercado = True
		ensure_resultados_fixtures()

	@classmethod
	def tearDownClass(cls):
		# The fixture shops are committed for this class. While any shop exists, Mercado refuses a
		# save of Stock Settings with the automatic price insert on, which ERPNext's test bootstrap
		# does when a later suite of the same run first imports it: the shops go when the class
		# ends (the fixture makes them again for whoever needs them).
		if getattr(cls, "has_mercado", False):
			from mercado.tests import test_resultados_cards as fixtures

			shops = [fixtures.SHOP_A, fixtures.SHOP_B]
			for doctype, field in (
				("Mercado Access", "shop"),
				("Mercado Shop Member", "parent"),
				("Mercado Shop POS Profile", "parent"),
				("Mercado Setting Override", "parent"),
				("Mercado Shop", "name"),
			):
				if frappe.db.table_exists(doctype):
					frappe.db.delete(doctype, {field: ["in", shops]})
			frappe.db.commit()  # nosemgrep: frappe-manual-commit -- undoes the fixture's own commit
			frappe.local._mercado_scope = None
		super().tearDownClass()

	def setUp(self):
		self.previous = frappe.session.user
		frappe.set_user("Administrator")
		frappe.local._resultados_cards = None

	def tearDown(self):
		frappe.set_user(self.previous)
		frappe.local._resultados_cards = None

	def need_mercado(self):
		if not self.has_mercado:
			self.skipTest("Mercado provides the sales cards")
		from mercado.tests import test_resultados_cards as fixtures

		return fixtures

	def card(self, out, key):
		return next((c for c in out["cards"] if c["key"] == key), None)

	# -- composition ---------------------------------------------------------

	def test_cards_come_in_board_order_with_their_drills(self):
		self.need_mercado()
		out = resultados.board(periodo="mes")
		keys = [c["key"] for c in out["cards"]]
		self.assertEqual(keys[:4], ["ventas", "tickets", "ticket_promedio", "promedio_diario"])
		order = [k for k in resultados.CARD_ORDER if k in keys]
		self.assertEqual(keys[: len(order)], order)
		self.assertEqual(self.card(out, "tendencia")["size"], "full")
		self.assertEqual(out["query"], {"periodo": "mes", "compara": "anterior", "empresa": "", "tienda": ""})
		ventas = self.card(out, "ventas")
		self.assertIsInstance(ventas["value"], float)
		self.assertEqual(ventas["drill"]["path"], "/crm/resultados/documentos")
		self.assertEqual(self.card(out, "por_cobrar")["drill"]["path"], "/crm/cobranza")
		self.assertTrue(out["scope"]["companies"])
		self.assertTrue(out["period"]["from"])

	def test_a_failing_provider_yields_one_blocked_card(self):
		providers = [
			("ventas", "crm.tests.test_reports.failing_card"),
			("efectivo", "crm.tests.test_reports.refusing_card"),
			("reparaciones", "crm.tests.test_reports.plain_card"),
		]
		with patch.object(resultados, "_providers", return_value=providers):
			out = resultados.board(periodo="hoy", compara="no")
		ventas, efectivo, plain = out["cards"]
		self.assertEqual(ventas["key"], "ventas")
		self.assertTrue(ventas["blocked_reason"])
		self.assertTrue(ventas["retry"])
		self.assertNotIn("value", ventas)
		self.assertEqual(efectivo["blocked_reason"], "Ask for the plain permission.")
		self.assertFalse(efectivo["retry"])
		self.assertEqual((plain["key"], plain["value"]), ("reparaciones", 3))
		# A failure is never cached: the retry asks the provider again.
		gen = resultados.generation()
		q = resultados.query("hoy", "no")
		self.assertIsNone(frappe.cache.get_value(resultados.cache_key("Administrator", "ventas", q, gen)))
		self.assertIsNotNone(
			frappe.cache.get_value(resultados.cache_key("Administrator", "reparaciones", q, gen))
		)

	# -- margin ----------------------------------------------------------------

	def test_sales_manager_without_gross_profit_gets_no_margin(self):
		fixtures = self.need_mercado()
		frappe.set_user(fixtures.SALES_MANAGER)
		out = resultados.board(periodo="mes")
		margen = self.card(out, "margen")
		self.assertTrue(margen["blocked_reason"])
		for field in ("value", "prev", "facts", "items"):
			self.assertNotIn(field, margen)
		self.assertIn("value", self.card(out, "ventas"))
		frappe.set_user(fixtures.ACCOUNTANT)
		self.assertIn("value", self.card(resultados.board(periodo="mes"), "margen"))

	# -- scope -----------------------------------------------------------------

	def test_company_user_permission_bounds_the_board(self):
		fixtures = self.need_mercado()
		company = fixtures.pick_company()
		user = fixtures.ensure_user(
			"resultados-crm-co@example.invalid", ["Sales Manager", fixtures.READER_ROLE]
		)
		fixtures._grant(user, fixtures.SHOP_A)
		if not frappe.db.exists("User Permission", {"user": user, "allow": "Company", "for_value": company}):
			frappe.get_doc(
				{"doctype": "User Permission", "user": user, "allow": "Company", "for_value": company}
			).insert(ignore_permissions=True)
		frappe.db.commit()
		frappe.set_user(user)
		out = resultados.board(periodo="mes")
		self.assertEqual(out["scope"]["companies"], [company])
		self.assertEqual([s["name"] for s in out["scope"]["shops"]], [fixtures.SHOP_A])
		outside = resultados.board(periodo="mes", empresa="Not My Company")
		ventas = self.card(outside, "ventas")
		self.assertTrue(ventas["blocked_reason"])
		self.assertNotIn("value", ventas)

	def test_shop_supervisor_only_sees_their_shop(self):
		fixtures = self.need_mercado()
		frappe.set_user(fixtures.SUPERVISOR)
		out = resultados.board(periodo="mes", tienda=fixtures.SHOP_B)
		self.assertTrue(self.card(out, "ventas")["blocked_reason"])
		self.assertEqual([s["name"] for s in resultados.board()["scope"]["shops"]], [fixtures.SHOP_A])

	# -- cache -----------------------------------------------------------------

	def test_cache_is_per_user(self):
		fixtures = self.need_mercado()
		resultados.board(periodo="semana")
		gen = resultados.generation()
		q = resultados.query("semana")
		mine = frappe.cache.get_value(resultados.cache_key("Administrator", "margen", q, gen))
		self.assertIn("value", mine)
		frappe.set_user(fixtures.SALES_MANAGER)
		theirs = self.card(resultados.board(periodo="semana"), "margen")
		self.assertTrue(theirs["blocked_reason"])
		self.assertTrue(
			frappe.cache.get_value(resultados.cache_key(fixtures.SALES_MANAGER, "margen", q, gen))[
				"blocked_reason"
			]
		)

	def test_submit_and_cancel_move_the_generation_and_refresh_the_numbers(self):
		fixtures = self.need_mercado()
		before = self.card(resultados.board(periodo="hoy", tienda=fixtures.SHOP_A), "ventas")["value"]
		gen = resultados.generation()
		sale = fixtures.make_sale(fixtures.PROFILE_A, 135)
		frappe.db.commit()
		self.assertEqual(resultados.generation(), gen + 1)
		after = self.card(resultados.board(periodo="hoy", tienda=fixtures.SHOP_A), "ventas")["value"]
		self.assertAlmostEqual(after - before, sale.grand_total, places=2)
		sale.reload()
		sale.flags.ignore_permissions = True
		sale.cancel()
		frappe.db.commit()
		self.assertEqual(resultados.generation(), gen + 2)
		again = self.card(resultados.board(periodo="hoy", tienda=fixtures.SHOP_A), "ventas")["value"]
		self.assertAlmostEqual(again, before, places=2)

	# -- documents lens ----------------------------------------------------------

	def test_documents_delegate_to_the_lens_with_the_same_query(self):
		fixtures = self.need_mercado()
		sale = fixtures.make_sale(fixtures.PROFILE_A, 90)
		frappe.db.commit()
		out = resultados.documents(tipo="ventas", periodo="hoy", tienda=fixtures.SHOP_A)
		self.assertIn(sale.name, {r["name"] for r in out["rows"]})
		self.assertEqual(out["query"]["tipo"], "ventas")
		ticket = resultados.document("Sales Invoice", sale.name)
		self.assertEqual(ticket["name"], sale.name)
		# A ticket also says where it can be returned and what the other apps add.
		self.assertIn("pos", ticket["register"])
		self.assertIsInstance(ticket["blocks"], dict)
		self.assertIn("customer", ticket)
		with self.assertRaises(frappe.PermissionError):
			resultados.document("User", "Administrator")
		frappe.set_user(fixtures.CASHIER)
		with self.assertRaises(frappe.PermissionError):
			resultados.documents(tipo="ventas")


def ticket_block(ctx):
	return {"seen": ctx["cost_visible"]}


def empty_block(ctx):
	return None


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestResultadosTicket(TestCase):
	"""What crm adds to a ticket: app blocks that fail alone, no history for the walk-in customer."""

	def test_each_app_block_is_named_after_its_function_and_fails_alone(self):
		from crm.api import resultados_ticket

		paths = [
			"crm.tests.test_reports.ticket_block",
			"crm.tests.test_reports.failing_card",
			"crm.tests.test_reports.empty_block",
		]
		with (
			patch.object(resultados_ticket.frappe, "get_hooks", return_value=paths),
			patch.object(resultados_ticket.frappe, "log_error") as logged,
		):
			out = resultados_ticket.blocks("Sales Invoice", "SINV-1", cost_visible=True)
		self.assertEqual(out, {"ticket_block": {"seen": True}})
		logged.assert_called_once()

	def test_the_walk_in_customer_has_no_history(self):
		from crm.api import resultados_ticket

		walk_in = {"customer": "General", "customer_name": "Publico en General"}
		self.assertTrue(resultados_ticket.is_walk_in(walk_in))
		self.assertIsNone(resultados_ticket.customer_summary(walk_in, "SINV-1"))
		self.assertTrue(resultados_ticket.is_walk_in({"customer": ""}))
		with patch.object(resultados_ticket.frappe.db, "get_value", return_value="General"):
			self.assertTrue(
				resultados_ticket.is_walk_in(
					{"customer": "General", "customer_name": "Mostrador", "pos_profile": "Caja"}
				)
			)
		with patch.object(resultados_ticket.frappe.db, "get_value", return_value="General"):
			self.assertFalse(
				resultados_ticket.is_walk_in(
					{"customer": "Ana López", "customer_name": "Ana López", "pos_profile": "Caja"}
				)
			)

	def test_a_cash_closing_stays_as_the_selling_app_sent_it(self):
		from crm.api import resultados_ticket

		closing = {"doctype": "POS Closing Shift", "name": "C-1"}
		self.assertEqual(resultados_ticket.compose("POS Closing Shift", "C-1", dict(closing)), closing)


@skipIf(not HAS_FRAPPE, "needs frappe")
class TestTratosWindows(TestCase):
	today = "2026-10-17"  # a Saturday

	def test_periods(self):
		self.assertEqual(window("hoy", self.today), (date(2026, 10, 17), date(2026, 10, 17)))
		self.assertEqual(window("ayer", self.today), (date(2026, 10, 16), date(2026, 10, 16)))
		self.assertEqual(window("semana", self.today), (date(2026, 10, 12), date(2026, 10, 17)))
		self.assertEqual(window("mes", self.today), (date(2026, 10, 1), date(2026, 10, 17)))
		self.assertEqual(window("mes_anterior", self.today), (date(2026, 9, 1), date(2026, 9, 30)))
		self.assertEqual(
			window("rango", self.today, "2026-08-02", "2026-08-09"), (date(2026, 8, 2), date(2026, 8, 9))
		)
		self.assertEqual(window("nope", self.today), (date(2026, 10, 1), date(2026, 10, 17)))

	def test_comparisons(self):
		start, end = date(2026, 10, 1), date(2026, 10, 17)
		self.assertEqual(compare_window("anterior", start, end), (date(2026, 9, 14), date(2026, 9, 30)))
		self.assertEqual(compare_window("anio", start, end), (date(2025, 10, 1), date(2025, 10, 17)))
		self.assertIsNone(compare_window("no", start, end))

	def test_delta_needs_a_previous_value(self):
		self.assertEqual(_pct(6, 4), 50.0)
		self.assertIsNone(_pct(6, 0))
		self.assertIsNone(_pct(6, None))


def _answers(value, promoter, passive, detractor):
	"""What doco's recommendation() returns for a window."""
	total = promoter + passive + detractor
	return {
		"value": value,
		"answers": total,
		"few": total < 5,
		"promoter": promoter,
		"passive": passive,
		"detractor": detractor,
	}


RANGE = {"user": "dueno@example.test", "periodo": "rango", "desde": "2026-10-01", "hasta": "2026-10-17"}


@skipIf(not HAS_FRAPPE, "needs frappe")
class TestEncuestasCard(TestCase):
	def service(self, windows, readable=True):
		asked = []

		def between(start, end):
			asked.append((start, end))
			return windows[(start, end)]

		fake = SimpleNamespace(may_read=lambda: readable, recommendation_between=between)
		return fake, asked

	def card(self, fake, **ctx):
		with patch.object(resultados_cards, "_encuestas_service", return_value=fake):
			return resultados_cards.encuestas({**RANGE, **ctx})

	def test_the_number_and_its_three_groups_come_from_encuestas(self):
		fake, asked = self.service(
			{
				(date(2026, 10, 1), date(2026, 10, 17)): _answers(40, 6, 2, 2),
				(date(2026, 9, 14), date(2026, 9, 30)): _answers(20, 3, 3, 1),
			}
		)
		card = self.card(fake)
		self.assertEqual(
			asked, [(date(2026, 10, 1), date(2026, 10, 17)), (date(2026, 9, 14), date(2026, 9, 30))]
		)
		self.assertEqual(
			(card["key"], card["format"], card["value"], card["prev"]), ("encuestas", "signed", 40, 20)
		)
		self.assertEqual((card["delta_pct"], card["delta_unit"]), (20, "pp"))
		self.assertEqual([fact["value"] for fact in card["facts"]], [6, 2, 2])
		self.assertTrue(all(fact["format"] == "count" for fact in card["facts"]))
		self.assertEqual((card["period"]["from"], card["period"]["to"]), ("2026-10-01", "2026-10-17"))
		self.assertEqual(card["drill"]["path"], "/crm/encuestas")
		self.assertEqual(card["drill"]["query"], {"view": "todas"})

	def test_no_answers_is_an_empty_card_not_zero(self):
		fake, _asked = self.service({(date(2026, 10, 1), date(2026, 10, 17)): _answers(None, 0, 0, 0)})
		card = self.card(fake, compara="no")
		self.assertIsNone(card["value"])
		self.assertIsNone(card["prev"])
		self.assertIsNone(card["delta_pct"])
		self.assertTrue(card["note"])

	def test_few_answers_say_so(self):
		fake, _asked = self.service({(date(2026, 10, 1), date(2026, 10, 17)): _answers(100, 2, 0, 0)})
		few = self.card(fake, compara="no")["note"]
		fake, _asked = self.service({(date(2026, 10, 1), date(2026, 10, 17)): _answers(40, 6, 2, 2)})
		self.assertNotEqual(few, self.card(fake, compara="no")["note"])

	def test_absent_for_who_may_not_read_answers_or_without_doco(self):
		fake, asked = self.service({}, readable=False)
		self.assertIsNone(self.card(fake))
		self.assertEqual(asked, [])
		self.assertIsNone(self.card(None))

	def test_the_shell_check_reads_no_answers(self):
		fake, asked = self.service({})
		self.assertEqual(self.card(fake, check=1), {"key": "encuestas"})
		self.assertEqual(asked, [])


UNITS = {"count", "money", "percent", "minutes", "hours", "rating"}


class TestResponseVerdict(unittest.TestCase):
	def test_answered_by_the_time_due_is_on_time(self):
		now = datetime(2026, 11, 16, 12, 0)
		due = now - timedelta(hours=1)
		self.assertTrue(metas.judge_response(due, due - timedelta(minutes=5), now))
		self.assertFalse(metas.judge_response(due, due + timedelta(minutes=5), now))
		# Unanswered: late once due has passed, not judged before.
		self.assertFalse(metas.judge_response(due, None, now))
		self.assertIsNone(metas.judge_response(now + timedelta(hours=1), None, now))
		self.assertIsNone(metas.judge_response(None, None, now))


class TestIndicators(unittest.TestCase):
	def setUp(self):
		frappe.local.crm_metas_inbox = None

	def tearDown(self):
		frappe.local.crm_metas_inbox = None

	def test_every_indicator_keeps_doco_metas_contract(self):
		rows = metas.indicators()
		self.assertTrue(rows)
		keys = [row["key"] for row in rows]
		self.assertEqual(len(keys), len(set(keys)))
		for row in rows:
			with self.subTest(key=row["key"]):
				self.assertIn(row["unit"], UNITS)
				self.assertIn(row["better"], ("higher", "lower"))
				self.assertTrue(row["label"] and row["group"] and row["help"])
				self.assertTrue(callable(row["values"]))
		self.assertIn("crm.metas.indicators", frappe.get_hooks("doco_metas_indicadores"))

	def test_inbox_figures_become_per_person_values_once_per_period(self):
		if not frappe.db.exists("DocType", "CRM Conversation"):
			self.skipTest("No inbox on this site")
		rows = [
			{
				"person": "ana@example.invalid",
				"first_responses": 4,
				"first_response_met_pct": 75.0,
				"avg_first_response_minutes": 12.5,
				"closed": 0,
				"resolution_met_pct": None,
				"ratings": 2,
				"avg_rating": 4.5,
				"replies": 9,
			},
			{"person": None, "first_responses": 3, "first_response_met_pct": 100.0},
		]
		by_key = {row["key"]: row for row in metas.indicators()}
		day = datetime(2026, 11, 16).date()
		with patch("crm.inbox.report.measure", return_value={"rows": rows}) as measure:
			met = by_key["inbox.primera_respuesta"]["values"](day, day)
			minutes = by_key["inbox.primera_respuesta_min"]["values"](day, day)
			closed = by_key["inbox.cerradas_a_tiempo"]["values"](day, day)
			rating = by_key["inbox.calificacion"]["values"](day, day)
		self.assertEqual(measure.call_count, 1)
		self.assertEqual(
			met,
			{"ana@example.invalid": {"value": 75.0, "n": 4, "detail": met["ana@example.invalid"]["detail"]}},
		)
		self.assertEqual(minutes["ana@example.invalid"]["value"], 12.5)
		# Nothing closed: not judged on closing in time.
		self.assertEqual(closed, {})
		self.assertEqual(rating["ana@example.invalid"]["n"], 2)


PROVIDERS = [
	("ventas", "mercado.resultados_cards.ventas"),
	("efectivo", "mercado.resultados_cards.efectivo"),
	("reparaciones", "taller.resultados_cards.reparaciones"),
]


def _check(key, path, ctx):
	assert ctx["check"] == 1
	if key == "efectivo":
		return {"key": key, "blocked_reason": "Solo el encargado ve el efectivo."}
	if key == "reparaciones":
		return None
	return {"key": key}


@skipIf(not HAS_FRAPPE, "needs frappe")
class TestCatalogo(TestCase):
	def test_only_the_cards_the_person_may_see(self):
		with (
			patch.object(tableros.resultados, "_providers", return_value=PROVIDERS),
			patch.object(tableros.resultados, "_call", side_effect=_check),
		):
			rows = tableros.catalogo({"user": "dueno@example.test"})
		self.assertEqual([r["id"] for r in rows], ["resultados.ventas"])
		self.assertEqual(rows[0]["resolver"], tableros.RESOLVER)
		self.assertEqual(rows[0]["app"], "mercado")
		self.assertIn("compara", rows[0]["params"])


@skipIf(not HAS_FRAPPE, "needs frappe")
class TestPeriodo(TestCase):
	def test_the_board_period_as_a_resultados_query(self):
		self.assertEqual(tableros.board_query("hoy"), {"periodo": "hoy"})
		self.assertEqual(tableros.board_query("este_mes"), {"periodo": "mes"})
		self.assertEqual(tableros.board_query("mes_pasado"), {"periodo": "mes_anterior"})
		with patch(
			"doco.docoutils.books.analytics_query.resolve_period",
			return_value=("2026-08-05", "2026-11-03"),
		):
			self.assertEqual(
				tableros.board_query("ultimos_90_dias"),
				{"periodo": "rango", "desde": "2026-08-05", "hasta": "2026-11-03"},
			)


@skipIf(not HAS_FRAPPE, "needs frappe")
class TestResolver(TestCase):
	def _board(self, cards):
		return patch.object(
			tableros.resultados,
			"board",
			return_value={
				"cards": cards,
				"currency": "MXN",
				"period": {"from": "2026-11-01", "to": "2026-11-03"},
				"query": {"periodo": "mes", "compara": "anterior"},
			},
		)

	def test_a_card_is_a_card_payload(self):
		card = {"key": "ventas", "label": "Ventas", "value": 1200, "format": "money"}
		with self._board([card]) as board:
			out = tableros.resolver("resultados.ventas", {"compara": "anio"}, {"periodo": "este_mes"})
		board.assert_called_once_with(card="ventas", compara="anio", empresa=None, tienda=None, periodo="mes")
		self.assertEqual(out["kind"], "card")

		self.assertEqual(out["card"], card)
		self.assertEqual(out["currency"], "MXN")

	def test_the_resultados_page_drives_the_period_and_the_filters(self):
		card = {"key": "ventas", "label": "Ventas", "value": 1200, "format": "money"}
		ctx = {
			"periodo": "rango",
			"desde": "2026-10-01",
			"hasta": "2026-10-31",
			"filtros": {"compara": "anio", "tienda": "Centro"},
		}
		with self._board([card]) as board:
			tableros.resolver("resultados.ventas", {"tienda": "Norte"}, ctx)
		board.assert_called_once_with(
			card="ventas",
			compara="anio",
			empresa=None,
			tienda="Norte",
			periodo="rango",
			desde="2026-10-01",
			hasta="2026-10-31",
		)

	def test_a_refused_card_says_why(self):
		blocked = {"key": "efectivo", "blocked_reason": "Solo el encargado ve el efectivo."}
		with self._board([blocked]):
			out = tableros.resolver("resultados.efectivo", {}, {"periodo": "hoy"})
		self.assertEqual(
			out, {"kind": "blocked", "reason": "Solo el encargado ve el efectivo.", "retry": False}
		)
		with self._board([]):
			self.assertEqual(
				tableros.resolver("resultados.efectivo", {}, {"periodo": "hoy"})["kind"], "blocked"
			)

	def test_another_source_is_not_this_adapters(self):
		with self.assertRaises(LookupError):
			tableros.resolver("grafica.ventas_dia", {}, {"periodo": "hoy"})


class TestWorkload(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		self.key = frappe.generate_hash(length=8)
		self.fixture_users = []
		self.point = "workload_fixture_" + self.key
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
		frappe.db.set_single_value("FCRM Settings", "currency", "USD")
		frappe.db.set_single_value("FCRM Settings", "workload_advisory_capacity", 1)
		self.seller = self.user("seller")
		self.target = self.user("target")
		self.manager = self.user("manager", "Sales Manager")
		self.statuses = {}
		for kind in ("Open", "Ongoing", "On Hold", "Lost"):
			self.statuses[kind] = (
				frappe.get_doc(
					{
						"doctype": "CRM Deal Status",
						"deal_status": f"Workload {kind} {self.key}",
						"type": kind,
						"probability": 50,
					}
				)
				.insert()
				.name
			)
		self.pipeline = self.make_pipeline()
		self.filters = {"pipeline": self.pipeline.name}

	def tearDown(self):
		frappe.set_user("Administrator")
		super().tearDown()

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
				frappe.clear_document_cache("FCRM Settings", "FCRM Settings")
				for user in self.fixture_users:
					frappe.clear_cache(user=user)
			finally:
				for name, callbacks in self.callbacks.items():
					setattr(frappe.db, name, callbacks)
				if hasattr(frappe.local, "_realtime_log"):
					del frappe.local._realtime_log
				if self.had_realtime_log:
					frappe.local._realtime_log = self.realtime_log

	def user(self, label, role="Sales User"):
		name = f"workload-{label}-{self.key}@example.invalid"
		self.fixture_users.append(name)
		frappe.get_doc(
			{
				"doctype": "User",
				"email": name,
				"first_name": label,
				"send_welcome_email": 0,
				"roles": [{"role": role}],
			}
		).insert()
		return name

	def make_pipeline(self):
		return frappe.get_doc(
			{
				"doctype": "CRM Pipeline",
				"pipeline_name": f"Workload {frappe.generate_hash(length=8)}",
				"currency": "USD",
				"probability_policy": "Manual",
				"stages": [{"status": status, "probability": 50} for status in self.statuses.values()],
			}
		).insert()

	def deal(self, owner=None, kind="Open", pipeline=None):
		doc = frappe.get_doc(
			{
				"doctype": "CRM Deal",
				"deal_name": "Workload fixture",
				"pipeline": pipeline or self.pipeline.name,
				"deal_owner": self.seller if owner is None else owner,
				"status": self.statuses["Open"],
				"currency": "USD",
				"expected_deal_value": 10,
				"expected_closure_date": add_days(today(), 7),
			}
		).insert()
		if kind != "Open":
			# Historical stage fixture, including Lost without a sales loss workflow.
			doc.db_set("status", self.statuses[kind])
		return doc

	def task(self, parent, due=None, owner=None):
		return (
			frappe.get_doc(
				{
					"doctype": "CRM Task",
					"title": "Follow up workload",
					"status": "Todo",
					"assigned_to": owner or self.seller,
					"reference_doctype": "CRM Deal",
					"reference_docname": parent.name,
					"due_date": due,
				}
			)
			.insert()
			.reload()
		)

	def command(self, doc):
		doc.reload()
		field = "assigned_to" if doc.doctype == "CRM Task" else "deal_owner"
		return {
			"doctype": doc.doctype,
			"name": doc.name,
			"modified": str(doc.modified),
			"owner": doc.get(field) or "",
		}

	def test_absent_marketing_capability_keeps_native_workload_and_advisory_capacity(self):
		deal = self.deal()
		self.deal(owner=self.target)
		# Optional discovery double only; native hooks keep their actual app graph.
		# A genuinely standalone site remains a separate acceptance cohort.
		with patch("crm.api.workload.get_installed_apps", return_value=["frappe", "crm"]):
			result = get_workload(self.filters)
		self.assertEqual(result["capacity"]["marketing"], {"state": "absent"})
		self.assertTrue(next(row for row in result["agents"] if row["user"] == self.target)["at_capacity"])
		self.assertTrue(reassign_bulk([self.command(deal)], self.target, self.filters)["results"][0]["ok"])
		self.assertEqual(frappe.db.get_value("CRM Deal", deal.name, "deal_owner"), self.target)

	def test_all_open_types_and_pages_reconcile_with_unassigned_drilldown(self):
		names = [self.deal(kind=("Open", "Ongoing", "On Hold")[index % 3]).name for index in range(26)]
		self.deal(kind="Lost")
		unassigned = self.deal(owner="")
		result = get_workload(self.filters)
		self.assertEqual(result["summary"]["open_deals"], 27)
		self.assertEqual(result["unassigned"]["open_deals"], 1)
		first = get_work_items(self.filters, owner=self.seller)
		last = get_work_items(self.filters, owner=self.seller, offset=first["next_offset"])
		self.assertEqual(first["total"], 26)
		self.assertTrue(first["has_more"])
		self.assertFalse(last["has_more"])
		self.assertCountEqual([row.name for row in first["items"] + last["items"]], names)
		self.assertEqual(get_work_items(self.filters, owner="")["items"][0].name, unassigned.name)

	def test_overdue_excludes_undated_future_and_done_and_keeps_closed_parent_work(self):
		parent = self.deal(kind="Lost")
		overdue = self.task(parent, add_days(now_datetime(), -1))
		self.task(parent)
		self.task(parent, add_days(now_datetime(), 1))
		done = self.task(parent, add_days(now_datetime(), -2))
		done.status = "Done"
		done.save()
		result = get_workload(self.filters)
		self.assertEqual(result["summary"]["open_tasks"], 3)
		self.assertEqual(result["summary"]["overdue_tasks"], 1)
		self.assertEqual(result["summary"]["undated_tasks"], 1)
		self.assertEqual(
			get_work_items(self.filters, kind="tasks", overdue=True)["items"][0].name, str(overdue.name)
		)

	def test_due_today_uses_the_site_day_boundary_and_the_overdue_relation(self):
		# A fixed site timestamp late in the site day: the next site day starts in 30 minutes.
		as_of = get_datetime(f"{add_days(today(), 3)} 23:30:00")
		parent = self.deal(kind="Lost")
		self.task(parent, add_to_date(as_of, minutes=-1))  # overdue, not due today
		late = self.task(parent, add_to_date(as_of, minutes=29))  # 23:59, due today
		self.task(parent, add_to_date(as_of, minutes=30))  # 00:00 next site day
		self.task(parent)  # undated
		mine = self.task(parent, as_of, self.target)  # due exactly now, other owner
		done = self.task(parent, add_to_date(as_of, minutes=10))
		done.status = "Done"
		done.save()
		with patch("crm.api.workload.now_datetime", return_value=as_of):
			result = get_workload(self.filters)
			# The team directory on a shared site can span several pages of people.
			rows, page = {}, result
			while True:
				rows.update({row["user"]: row for row in page["agents"]})
				if not page["has_more"]:
					break
				page = get_workload(self.filters, page["next_offset"])
			self.assertEqual(result["summary"]["due_today"], 2)
			self.assertEqual(result["summary"]["overdue_tasks"], 1)
			self.assertEqual(rows[self.seller]["due_today"], 1)
			self.assertEqual(rows[self.target]["due_today"], 1)
			self.assertEqual(rows[self.manager]["due_today"], 0)
			queue = get_work_items(self.filters, kind="tasks", due_today=True)
			self.assertEqual(queue["total"], 2)
			self.assertCountEqual([row.name for row in queue["items"]], [str(late.name), str(mine.name)])
			self.assertEqual(
				[
					row.name
					for row in get_work_items(self.filters, kind="tasks", owner=self.seller, due_today=1)[
						"items"
					]
				],
				[str(late.name)],
			)
			with self.assertRaises(frappe.ValidationError):
				get_work_items(self.filters, kind="tasks", overdue=True, due_today=True)

	def test_due_today_follows_the_same_permission_and_scope_as_overdue(self):
		as_of = get_datetime(f"{add_days(today(), 3)} 12:00:00")
		visible = self.deal(owner=self.manager)
		self.task(visible, add_to_date(as_of, hours=1), self.manager)
		self.task(visible, add_to_date(as_of, hours=-1), self.manager)
		hidden_pipeline = self.make_pipeline()
		hidden = self.deal(owner=self.manager, pipeline=hidden_pipeline.name)
		self.task(hidden, add_to_date(as_of, hours=1), self.manager)
		self.task(hidden, add_to_date(as_of, hours=-1), self.manager)
		hidden_pipeline.append("roles", {"role": "System Manager"})
		hidden_pipeline.save()
		frappe.set_user(self.manager)
		with patch("crm.api.workload.now_datetime", return_value=as_of):
			scopes = (
				(self.filters, 1),
				({"pipeline": hidden_pipeline.name}, 0),
				({**self.filters, "company": f"Workload none {self.key}"}, 0),
			)
			for scope, expected in scopes:
				summary = get_workload(scope)["summary"]
				self.assertEqual(summary["due_today"], expected)
				self.assertEqual(summary["overdue_tasks"], expected)
				self.assertEqual(get_work_items(scope, kind="tasks", due_today=True)["total"], expected)

	def test_seller_reads_only_their_own_row_and_queue_and_cannot_reassign(self):
		as_of = get_datetime(f"{add_days(today(), 3)} 12:00:00")
		own = self.deal()
		other = self.deal(owner=self.target)
		self.deal(owner="")
		self.task(own, add_to_date(as_of, hours=1))
		self.task(other, add_to_date(as_of, hours=1), self.target)
		frappe.db.set_single_value("FCRM Settings", "workload_advisory_capacity", 0)
		command = self.command(own)
		frappe.set_user(self.seller)
		with patch("crm.api.workload.now_datetime", return_value=as_of):
			result = get_workload(self.filters)
			self.assertEqual(result["scope"], "self")
			self.assertFalse(result["can_reassign"])
			self.assertEqual([row["user"] for row in result["agents"]], [self.seller])
			self.assertEqual(result["total_agents"], 1)
			self.assertEqual(result["candidates"], [])
			self.assertEqual(result["unassigned"], {})
			self.assertEqual(result["summary"]["open_deals"], 1)
			self.assertEqual(result["summary"]["due_today"], 1)
			for owner in (None, "", self.target, self.manager):
				queue = get_work_items(self.filters, owner=owner)
				self.assertEqual([row.name for row in queue["items"]], [own.name])
				tasks = get_work_items(self.filters, kind="tasks", owner=owner, due_today=True)
				self.assertEqual({row.owner for row in tasks["items"]}, {self.seller})
		with self.assertRaises(frappe.PermissionError):
			reassign_bulk([command], self.target, self.filters)
		frappe.set_user("Administrator")
		self.assertEqual(frappe.db.get_value("CRM Deal", own.name, "deal_owner"), self.seller)
		frappe.set_user(self.manager)
		self.assertEqual(get_workload(self.filters)["scope"], "team")

	def test_user_without_a_crm_role_cannot_read_or_reassign(self):
		command = self.command(self.deal())
		outsider = self.user("outsider", "Website Manager")
		frappe.set_user(outsider)
		for action in (
			lambda: get_workload(self.filters),
			lambda: get_work_items(self.filters),
			lambda: reassign_bulk([command], self.target, self.filters),
		):
			with self.assertRaises(frappe.PermissionError):
				action()

	def test_restricted_pipeline_never_leaks_parent_or_task_despite_owner_share(self):
		visible = self.deal(owner=self.manager)
		hidden_pipeline = self.make_pipeline()
		hidden = self.deal(owner=self.manager, pipeline=hidden_pipeline.name)
		self.task(hidden, add_days(now_datetime(), -1), self.manager)
		hidden_pipeline.append("roles", {"role": "System Manager"})
		hidden_pipeline.save()
		frappe.set_user(self.manager)
		self.assertFalse(frappe.has_permission("CRM Deal", "read", doc=hidden))
		result = get_workload({"pipeline": hidden_pipeline.name})
		self.assertEqual(result["summary"]["open_deals"], 0)
		self.assertEqual(result["summary"]["open_tasks"], 0)
		self.assertEqual(get_work_items({"pipeline": hidden_pipeline.name})["total"], 0)
		self.assertEqual(get_work_items(self.filters)["items"][0].name, visible.name)

	def test_hierarchy_limits_candidates_and_rows(self):
		root = frappe.get_doc(
			{"doctype": "CRM Sales Hierarchy", "user": self.manager, "is_group": 1}
		).insert()
		frappe.get_doc(
			{"doctype": "CRM Sales Hierarchy", "user": self.seller, "reports_to": root.name}
		).insert()
		frappe.db.set_single_value("FCRM Settings", "enable_sales_hierarchy", 1)
		frappe.db.set_single_value("FCRM Settings", "sales_hierarchy_own_tree", 1)
		own = self.deal()
		self.deal(owner=self.target)
		command = self.command(own)
		frappe.set_user(self.manager)
		result = get_workload(self.filters)
		self.assertEqual(result["summary"]["open_deals"], 1)
		self.assertNotIn(self.target, [row["user"] for row in result["candidates"]])
		self.assertFalse(reassign_bulk([command], self.target, self.filters)["results"][0]["ok"])

	def test_partial_bulk_retains_stale_error_and_native_assignment_task_continuity(self):
		first, stale = self.deal(), self.deal()
		task = self.task(first, add_days(now_datetime(), 1))
		commands = [self.command(first), self.command(stale)]
		stale.next_step = "Changed after manager loaded queue"
		stale.save()
		result = reassign_bulk(commands, self.target, self.filters)
		self.assertTrue(result["results"][0]["ok"])
		self.assertEqual(result["results"][1]["error_type"], "TimestampMismatchError")
		self.assertEqual(frappe.db.get_value("CRM Deal", stale.name, "deal_owner"), self.seller)
		self.assertEqual(frappe.db.get_value("CRM Task", task.name, "assigned_to"), self.seller)
		self.assertTrue(
			frappe.db.exists(
				"ToDo",
				{
					"reference_type": "CRM Deal",
					"reference_name": first.name,
					"allocated_to": self.target,
					"status": "Open",
				},
			)
		)
		result = reassign_bulk([self.command(task)], self.target, self.filters)
		self.assertTrue(result["results"][0]["ok"])
		self.assertEqual(frappe.db.get_value("CRM Task", task.name, "assigned_to"), self.target)
		self.assertFalse(
			frappe.db.exists(
				"ToDo",
				{
					"reference_type": "CRM Task",
					"reference_name": task.name,
					"allocated_to": self.seller,
					"status": "Open",
				},
			)
		)

	def test_target_current_pipeline_permission_and_disabled_status_are_rechecked(self):
		doc = self.deal()
		other = self.make_pipeline()
		frappe.get_doc(
			{
				"doctype": "User Permission",
				"user": self.target,
				"allow": "CRM Pipeline",
				"for_value": other.name,
				"apply_to_all_doctypes": 1,
			}
		).insert()
		result = reassign_bulk([self.command(doc)], self.target, self.filters)
		self.assertFalse(result["results"][0]["ok"])
		self.assertEqual(frappe.db.get_value("CRM Deal", doc.name, "deal_owner"), self.seller)
		frappe.db.set_value("User", self.seller, "enabled", 0)
		self.assertNotIn(self.seller, [row["user"] for row in get_workload(self.filters)["candidates"]])

	def test_native_save_failure_rolls_back_only_that_row(self):
		first, second = self.deal(), self.deal()
		from crm.fcrm.doctype.crm_deal.crm_deal import CRMDeal

		original = CRMDeal.validate

		def fail_one(doc):
			original(doc)
			if doc.name == first.name:
				frappe.throw("Synthetic controller rejection")

		with patch.object(CRMDeal, "validate", fail_one):
			result = reassign_bulk([self.command(first), self.command(second)], self.target, self.filters)
		self.assertFalse(result["results"][0]["ok"])
		self.assertTrue(result["results"][1]["ok"])
		self.assertEqual(frappe.db.get_value("CRM Deal", first.name, "deal_owner"), self.seller)
		self.assertFalse(
			frappe.db.exists(
				"ToDo",
				{
					"reference_type": "CRM Deal",
					"reference_name": first.name,
					"allocated_to": self.target,
					"status": "Open",
				},
			)
		)

	def test_capacity_validation_and_unknown_shift_are_explicit(self):
		settings = frappe.get_doc("FCRM Settings")
		settings.workload_advisory_capacity = -1
		with self.assertRaises(frappe.ValidationError):
			settings.save()
		with patch("crm.api.workload.get_installed_apps", return_value=["frappe", "crm"]):
			result = get_workload(self.filters)
		self.assertTrue(all(row["shift"] == "unknown" for row in result["agents"]))

	def test_company_filter_and_user_permission_intersect_the_same_queue(self):
		companies = []
		for index in range(2):
			name = f"Workload Company {index} {self.key}"
			if frappe.db.exists("DocType", "Company"):
				name = (
					frappe.get_doc(
						{
							"doctype": "Company",
							"company_name": name,
							"abbr": f"W{index}{self.key[:4]}",
							"default_currency": "USD",
							"country": "Mexico",
						}
					)
					.insert()
					.name
				)
			companies.append(name)
		left = self.deal()
		left.sales_company = companies[0]
		left.save()
		right = self.deal()
		right.sales_company = companies[1]
		right.save()
		for company, expected in zip(companies, (left, right), strict=True):
			scope = {**self.filters, "company": company}
			self.assertEqual(get_workload(scope)["summary"]["open_deals"], 1)
			self.assertEqual(get_work_items(scope)["items"][0].name, expected.name)
		self.assertTrue(set(companies).issubset(get_workload(self.filters)["companies"]))
		# CRM alone has Data company identifiers; when ERP owns Company records,
		# its native User Permission also constrains the same CRM record queries.
		if frappe.db.exists("DocType", "Company"):
			frappe.get_doc(
				{
					"doctype": "User Permission",
					"user": self.manager,
					"allow": "Company",
					"for_value": companies[0],
					"apply_to_all_doctypes": 1,
				}
			).insert()
			frappe.set_user(self.manager)
			self.assertEqual(get_workload(self.filters)["summary"]["open_deals"], 1)
			self.assertEqual(get_work_items(self.filters)["items"][0].name, left.name)

	def test_converted_lead_is_not_open_work_even_when_legacy_status_is_open(self):
		lead = frappe.get_doc(
			{
				"doctype": "CRM Lead",
				"first_name": "Workload converted",
				"pipeline": self.pipeline.name,
				"lead_owner": self.seller,
			}
		).insert()
		self.assertEqual(get_work_items(self.filters, kind="leads")["total"], 1)
		lead.db_set("converted", 1)
		self.assertEqual(get_workload(self.filters)["summary"]["open_leads"], 0)
		self.assertEqual(get_work_items(self.filters, kind="leads")["total"], 0)

	def test_failed_row_discards_commit_callbacks_and_realtime_but_keeps_parent_and_success(self):
		from frappe.utils import CallbackManager

		from crm.fcrm.doctype.crm_deal.crm_deal import CRMDeal

		first, second = self.deal(), self.deal()
		commands = [self.command(first), self.command(second)]
		names = ("before_commit", "after_commit", "before_rollback", "after_rollback")
		original_managers = {name: getattr(frappe.db, name) for name in names}
		managers = {name: CallbackManager() for name in names}
		missing = object()
		original_log = getattr(frappe.local, "_realtime_log", missing)
		seen, emitted = [], []
		original_validate = CRMDeal.validate

		def validate(doc):
			original_validate(doc)
			for name in names:
				getattr(frappe.db, name).add(lambda name=name, docname=doc.name: seen.append((name, docname)))
			frappe.publish_realtime(
				"workload-fixture", {"record": doc.name}, user="Administrator", after_commit=True
			)
			if doc.name == first.name:
				frappe.throw("Reject after native validation and callback registration")

		try:
			for name, manager in managers.items():
				setattr(frappe.db, name, manager)
			if hasattr(frappe.local, "_realtime_log"):
				del frappe.local._realtime_log
			managers["after_commit"].add(lambda: seen.append(("after_commit", "parent")))
			frappe.publish_realtime(
				"workload-fixture", {"record": "parent"}, user="Administrator", after_commit=True
			)
			with (
				patch.object(CRMDeal, "validate", validate),
				patch(
					"frappe.realtime.emit_via_redis",
					side_effect=lambda event, message, room: emitted.append(
						{"event": event, "message": message, "room": room}
					),
				),
			):
				result = reassign_bulk(commands, self.target, self.filters)
				self.assertEqual([row["ok"] for row in result["results"]], [False, True])
				self.assertCountEqual(seen, [("before_rollback", first.name), ("after_rollback", first.name)])
				for name, manager in managers.items():
					self.assertIs(getattr(frappe.db, name), manager)
				# Exercise the real CallbackManagers without committing test fixtures
				# or publishing Redis events; only the external emission is doubled.
				managers["before_commit"].run()
				managers["after_commit"].run()
			self.assertIn(("after_commit", "parent"), seen)
			self.assertIn(("before_commit", second.name), seen)
			self.assertIn(("after_commit", second.name), seen)
			self.assertNotIn(("before_commit", first.name), seen)
			self.assertNotIn(("after_commit", first.name), seen)
			self.assertCountEqual(
				[event["message"]["record"] for event in emitted if event["event"] == "workload-fixture"],
				["parent", second.name],
			)
			self.assertEqual(frappe.db.get_value("CRM Deal", first.name, "deal_owner"), self.seller)
			self.assertEqual(frappe.db.get_value("CRM Deal", second.name, "deal_owner"), self.target)
		finally:
			for name, manager in original_managers.items():
				setattr(frappe.db, name, manager)
			if original_log is missing:
				if hasattr(frappe.local, "_realtime_log"):
					del frappe.local._realtime_log
			else:
				frappe.local._realtime_log = original_log

	def test_user_profile_mask_never_leaks_directory_labels_or_private_fields(self):
		self.deal()
		meta_type = type(frappe.get_meta("User"))
		original = meta_type.get_masked_fields

		def masked(meta, *args, **kwargs):
			return (
				[
					frappe._dict(fieldname="full_name"),
					frappe._dict(fieldname="enabled"),
					frappe._dict(fieldname="user_type"),
				]
				if meta.name == "User"
				else original(meta, *args, **kwargs)
			)

		with patch.object(meta_type, "get_masked_fields", masked):
			result = get_workload(self.filters)
		row = next(row for row in result["agents"] if row["user"] == self.seller)
		self.assertEqual(row["full_name"], self.seller)
		self.assertNotIn("enabled", row)
		self.assertNotIn("user_type", row)
		self.assertEqual(
			next(row for row in result["candidates"] if row["user"] == self.seller)["full_name"], self.seller
		)

	def test_optional_source_outages_do_not_remove_real_core_workload(self):
		from crm.api import workload

		self.deal()
		original_doc, original_exists, original_fields = frappe.get_doc, frappe.db.exists, workload._fields

		def doc(doctype, *args, **kwargs):
			if doctype == "Marketing Settings":
				raise RuntimeError("Synthetic optional source outage")
			return original_doc(doctype, *args, **kwargs)

		def exists(doctype, name=None, *args, **kwargs):
			if doctype == "DocType" and name == "Marketing Settings":
				return True
			return original_exists(doctype, name, *args, **kwargs)

		def fields(doctype, *args, **kwargs):
			if doctype == "Employee":
				raise RuntimeError("Synthetic optional HRMS outage")
			return original_fields(doctype, *args, **kwargs)

		with (
			patch(
				"crm.api.workload.get_installed_apps",
				return_value=["frappe", "crm", "doco_marketing", "hrms"],
			),
			patch("crm.api.workload.frappe.get_doc", side_effect=doc),
			patch("crm.api.workload.frappe.db.exists", side_effect=exists),
			patch("crm.api.workload._fields", side_effect=fields),
		):
			result = get_workload(self.filters)
		self.assertEqual(result["summary"]["open_deals"], 1)
		self.assertEqual(result["capacity"]["marketing"]["state"], "unavailable")
		self.assertTrue(all(row["shift"] == "unknown" for row in result["agents"]))

	def test_optional_database_failures_are_not_reported_as_valid_core_results(self):
		from crm.api.workload import _capacity, _optional_failure, _shifts

		for error in (frappe.QueryDeadlockError, frappe.QueryTimeoutError):
			with self.assertRaises(error):
				_optional_failure(error("Synthetic wrapped database failure"))

		failure = frappe.db.OperationalError(1213, "Synthetic deadlock classification")
		with patch("crm.api.workload.get_installed_apps", side_effect=failure):
			with self.assertRaises(frappe.db.OperationalError):
				_capacity()
			with self.assertRaises(frappe.db.OperationalError):
				_shifts([self.seller])

	def test_native_numeric_task_ids_round_trip_and_malformed_ids_are_rejected(self):
		parent = self.deal(owner=self.target)
		tasks = [self.task(parent), self.task(parent)]
		rows = get_work_items(self.filters, kind="tasks")["items"]
		self.assertEqual({row.name for row in rows}, {str(task.name) for task in tasks})
		self.assertTrue(all(isinstance(row.name, str) for row in rows))
		# The first is the real queue DTO; the second is the native Document's
		# integer identity used by Desk/API callers. Both run the real controller.
		commands = [
			{key: str(rows[0][key]) for key in ("doctype", "name", "modified", "owner")},
			self.command(next(task for task in tasks if str(task.name) != rows[0].name)),
		]
		self.assertIs(type(commands[1]["name"]), int)
		result = reassign_bulk(commands, self.target, self.filters)
		self.assertTrue(all(row["ok"] for row in result["results"]), result)
		self.assertTrue(all(isinstance(row["name"], str) for row in result["results"]))
		for task in tasks:
			self.assertEqual(task.reload().assigned_to, self.target)
		for invalid in (True, 0, -1, 1.5, [], {}):
			with self.subTest(name=invalid), self.assertRaises(frappe.ValidationError):
				reassign_bulk([{**commands[0], "name": invalid}], self.seller, self.filters)


class TestWorkloadShiftEvidence(UnitTestCase):
	"""HRMS read-adapter doubles only; no claim of native HRMS integration."""

	def shift(
		self, now, *, start="09:00:00", end="17:00:00", end_date=None, hidden=False, missing_window=False
	):
		from datetime import datetime

		from crm.api.workload import _shifts

		employee = frappe._dict(name="employee-a", user_id="seller@example.invalid")
		assignment = frappe._dict(
			name="shift-a",
			employee=employee.name,
			shift_type="day",
			start_date="2026-09-24",
			end_date=end_date,
		)
		window = frappe._dict(name="day", start_time=start, end_time=end)

		def read(doctype, **kwargs):
			return {
				"Employee": [employee],
				"Shift Assignment": [assignment],
				"Shift Type": [] if missing_window else [window],
			}[doctype]

		def all_rows(doctype, **kwargs):
			if doctype == "Employee":
				return [employee]
			return (
				[assignment, frappe._dict(name="hidden", employee=employee.name)] if hidden else [assignment]
			)

		with (
			patch("crm.api.workload.get_installed_apps", return_value=["frappe", "crm", "hrms"]),
			patch("crm.api.workload.frappe.has_permission", return_value=True),
			patch("crm.api.workload._fields"),
			patch("crm.api.workload.frappe.get_list", side_effect=read),
			patch("crm.api.workload.frappe.get_all", side_effect=all_rows),
			patch("crm.api.workload.now_datetime", return_value=datetime.fromisoformat(now)),
		):
			return _shifts([employee.user_id])[employee.user_id][0]

	def test_day_shift_positive_and_complete_negative_evidence(self):
		self.assertEqual(self.shift("2026-09-26 12:00:00"), "on_shift")
		self.assertEqual(self.shift("2026-09-26 18:00:00"), "off_shift")

	def test_overnight_shift_uses_assignment_start_day_after_midnight(self):
		self.assertEqual(
			self.shift("2026-09-26 01:00:00", start="22:00:00", end="06:00:00", end_date="2026-09-25"),
			"on_shift",
		)
		self.assertEqual(
			self.shift("2026-09-26 07:00:00", start="22:00:00", end="06:00:00", end_date="2026-09-25"),
			"off_shift",
		)

	def test_hidden_assignment_or_unreadable_window_cannot_prove_off_shift(self):
		self.assertEqual(self.shift("2026-09-26 18:00:00", hidden=True), "unknown")
		self.assertEqual(self.shift("2026-09-26 18:00:00", missing_window=True), "unknown")

	def test_zero_length_window_is_unknown_not_a_fabricated_all_day_shift(self):
		self.assertEqual(self.shift("2026-09-26 12:00:00", start="09:00:00", end="09:00:00"), "unknown")

	def test_optional_hrms_runtime_outage_is_unknown(self):
		from crm.api.workload import _shifts

		with (
			patch("crm.api.workload.get_installed_apps", return_value=["frappe", "crm", "hrms"]),
			patch("crm.api.workload.frappe.has_permission", return_value=True),
			patch("crm.api.workload._fields"),
			patch(
				"crm.api.workload.frappe.get_list", side_effect=RuntimeError("Synthetic HRMS source outage")
			),
		):
			result = _shifts(["seller@example.invalid"])
		self.assertEqual(result["seller@example.invalid"][0], "unknown")
		self.assertIn("unavailable", result["seller@example.invalid"][1])
