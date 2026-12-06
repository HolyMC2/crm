"""Native Frappe lifecycle, SQL scope, immutable history and idempotent offers.

Two real connections with an intentionally stale MariaDB read view.

Run on the disposable native test site. This separate class commits only its
synthetic fixture and cleans it afterwards; no IntegrationTestCase outer lock.

Full-graph native ERP fixtures; no mocked quotation, ItemPrice or financial calculation.

Requires normal same-site ERP CRM custom fields to have been installed in the
disposable site before the test transaction (enabling ERPNext CRM Settings).

Native canonical tasks, immutable revision stops, actor scope and takeover.

Customer links for issued offers: token capability, exposure contract and guest actions.

Plain-Python financial boundary tests; no Frappe or provider doubles.

The assistant's read-only role and the administrator read every offer; writes follow the deal.
"""

import json
import secrets
import unittest
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from unittest import TestCase
from unittest.mock import patch
from uuid import uuid4

import frappe
from frappe.custom.doctype.property_setter.property_setter import make_property_setter
from frappe.tests import IntegrationTestCase
from frappe.utils import add_days, add_to_date, now_datetime, nowdate
from werkzeug.datastructures import Headers

from crm.api import conversations, offers, webchat
from crm.offers import follow_up, service, share
from crm.offers import permissions as offers_reader_scope
from crm.offers.contract import calculate, digest, terms_snapshot


class OfferFixture:
	def make_fixture(self):
		frappe.set_user("Administrator")
		frappe.db.set_single_value("FCRM Settings", "currency", "USD")
		self.key = frappe.generate_hash(length=8)
		self.user = f"offer-{self.key}@example.invalid"
		frappe.get_doc(
			{
				"doctype": "User",
				"email": self.user,
				"first_name": "Offer",
				"send_welcome_email": 0,
				"roles": [{"role": "Sales User"}],
			}
		).insert()
		status = frappe.get_doc(
			{
				"doctype": "CRM Deal Status",
				"deal_status": f"Offer Open {self.key}",
				"type": "Open",
				"position": 1,
				"probability": 50,
			}
		).insert()
		self.pipeline = frappe.get_doc(
			{
				"doctype": "CRM Pipeline",
				"pipeline_name": f"Offers {self.key}",
				"currency": "USD",
				"probability_policy": "Manual",
				"stages": [{"status": status.name, "probability": 50}],
			}
		).insert()
		self.deal = frappe.get_doc(
			{
				"doctype": "CRM Deal",
				"pipeline": self.pipeline.name,
				"status": status.name,
				"deal_owner": self.user,
				"currency": "USD",
				"expected_deal_value": 100,
				"expected_closure_date": add_days(nowdate(), 14),
				"probability": 50,
			}
		).insert()
		self.other = frappe.get_doc(
			{
				"doctype": "CRM Deal",
				"pipeline": self.pipeline.name,
				"status": status.name,
				"deal_owner": "Administrator",
				"currency": "USD",
				"expected_deal_value": 9000,
				"expected_closure_date": add_days(nowdate(), 14),
				"probability": 50,
			}
		).insert()
		self.values = {
			"title": "Service proposal",
			"currency": "USD",
			"valid_until": add_days(nowdate(), 14),
			"terms": "Service appointment by agreement",
			"products": [
				{"product_name": "Installation", "qty": 3, "rate": "19.995", "discount_percentage": 10}
			],
		}

	def draft(self, **overrides):
		return offers.save_draft(
			self.deal.name, {**self.values, **overrides}, request_id=frappe.generate_hash(length=16)
		)

	def accepted(self):
		draft = self.draft()
		issued = offers.issue(draft["name"], str(draft["modified"]))
		return offers.record_decision(
			issued["name"],
			"Accepted",
			"Email",
			"Customer Maria accepted revision 1 by email.",
			str(issued["modified"]),
		)


class TestOffers(OfferFixture, IntegrationTestCase):
	def setUp(self):
		super().setUp()
		self.make_fixture()

	def tearDown(self):
		frappe.set_user("Administrator")
		super().tearDown()

	def test_standalone_service_offer_never_requires_an_erp_import(self):
		# Limit the optional-app simulation to the capability boundary. Replacing
		# the framework's registry also breaks unrelated installed-app SQL hooks.
		with patch.object(service, "get_installed_apps", return_value=["frappe", "crm"]):
			result = self.accepted()
			self.assertEqual(result["net_total"], 53.99)
			self.assertEqual(result["status"], "Accepted")
			self.assertFalse(result["capabilities"]["can_erp"])
			self.assertFalse(offers.get_offers(self.deal.name)["erp_available"])
		self.deal.reload()
		self.assertEqual(self.deal.expected_deal_value, 100)
		self.assertEqual(self.deal.status, self.pipeline.stages[0].status)

	def test_create_replay_and_changed_request_identity(self):
		first = offers.save_draft(self.deal.name, self.values, request_id=self.key)
		saved = frappe.get_doc("CRM Offer", first["name"])
		self.assertEqual(saved.name, "CRM-OFF-" + saved.request_key[:24])
		self.assertEqual((saved.root_offer, saved.revision), (saved.name, 1))
		replay = offers.save_draft(self.deal.name, self.values, request_id=self.key)
		self.assertEqual(first["name"], replay["name"])
		self.assertEqual(frappe.db.count("CRM Offer", {"deal": self.deal.name}), 1)
		with self.assertRaises(frappe.ValidationError):
			offers.save_draft(self.deal.name, {**self.values, "title": "Different"}, request_id=self.key)

	def test_stale_draft_edit_does_not_replace_saved_work(self):
		draft = self.draft()
		saved = offers.save_draft(
			self.deal.name,
			{**self.values, "title": "Latest edit"},
			name=draft["name"],
			modified=str(draft["modified"]),
		)
		with self.assertRaises(frappe.TimestampMismatchError):
			offers.save_draft(
				self.deal.name,
				{**self.values, "title": "Stale edit"},
				name=draft["name"],
				modified=str(draft["modified"]),
			)
		self.assertEqual(offers.get_offer(saved["name"])["title"], "Latest edit")

	def test_issue_and_decision_exact_retry_keep_one_evidence_record(self):
		draft = self.draft()
		issued = offers.issue(draft["name"], str(draft["modified"]))
		self.assertEqual(
			offers.issue(draft["name"], str(draft["modified"]))["issued_at"], issued["issued_at"]
		)
		arguments = (
			issued["name"],
			"Accepted",
			"Phone",
			"Maria confirmed the exact printed revision.",
			str(issued["modified"]),
		)
		accepted = offers.record_decision(*arguments)
		self.assertEqual(offers.record_decision(*arguments)["decision_at"], accepted["decision_at"])
		with self.assertRaises(frappe.TimestampMismatchError):
			offers.record_decision(
				issued["name"], "Rejected", "Phone", "Different decision", str(issued["modified"])
			)
		self.assertEqual(offers.get_offer(accepted["name"])["decision_evidence"], arguments[3])

	def test_revision_never_inherits_acceptance_and_replay_returns_same_new_draft(self):
		accepted = self.accepted()
		revision = offers.revise(accepted["name"], self.key)
		self.assertEqual(revision["revision"], 2)
		self.assertEqual(revision["status"], "Draft")
		self.assertFalse(revision["decision_at"])
		self.assertEqual(offers.revise(accepted["name"], self.key)["name"], revision["name"])
		history = offers.get_offer(accepted["name"])
		self.assertEqual(history["status"], "Accepted")
		self.assertFalse(history["is_current"])
		self.assertFalse(history["capabilities"]["can_erp"])
		with self.assertRaises(frappe.ValidationError):
			offers.revise(accepted["name"], self.key + "second")

	def test_native_save_cannot_mutate_issued_terms_or_forge_acceptance(self):
		accepted = self.accepted()
		doc = frappe.get_doc("CRM Offer", accepted["name"])
		doc.products[0].rate = 1
		with self.assertRaises(frappe.PermissionError):
			doc.save()
		self.assertEqual(offers.get_offer(accepted["name"])["net_total"], 53.99)
		with self.assertRaises(frappe.PermissionError):
			frappe.delete_doc("CRM Offer", accepted["name"])

	def test_issue_rejects_expired_validity_and_decision_rejects_expired_issued_offer(self):
		past = self.draft(valid_until=add_days(nowdate(), -1))
		with self.assertRaises(frappe.ValidationError):
			offers.issue(past["name"], str(past["modified"]))
		draft = self.draft(valid_until=nowdate())
		issued = offers.issue(draft["name"], str(draft["modified"]))
		with patch("crm.offers.service.nowdate", return_value=add_days(nowdate(), 1)):
			self.assertEqual(offers.get_offer(issued["name"])["effective_status"], "Expired")
			with self.assertRaises(frappe.ValidationError):
				offers.record_decision(
					issued["name"], "Accepted", "Email", "Late reply", str(issued["modified"])
				)
			self.assertEqual(offers.expire(issued["name"], str(issued["modified"]))["status"], "Expired")

	def test_restricted_user_cannot_read_print_write_or_list_another_deals_offer(self):
		own = self.draft()
		other = offers.save_draft(self.other.name, self.values, request_id=self.key)
		frappe.set_user(self.user)
		self.assertEqual(offers.get_offer(own["name"])["deal"], self.deal.name)
		for operation in (
			lambda: offers.get_offer(other["name"]),
			lambda: offers.preview(other["name"]),
			lambda: offers.get_offers(self.other.name),
			lambda: offers.issue(other["name"], str(other["modified"])),
		):
			with self.assertRaises(frappe.PermissionError):
				operation()
		visible = frappe.get_list("CRM Offer", pluck="name", limit_page_length=0)
		self.assertIn(own["name"], visible)
		self.assertNotIn(other["name"], visible)

	def test_permissioned_preview_escapes_customer_text_and_keeps_amount_labels_truthful(self):
		draft = self.draft(title="<script>alert(1)</script>", terms="<img src=x onerror=alert(1)>")
		html = offers.preview(draft["name"])["html"]
		self.assertNotIn("<script>", html)
		self.assertNotIn("<img ", html)
		self.assertIn("53.99 USD", html)
		self.assertIn("Taxes are not calculated", html)

	def test_paginated_history_preserves_latest_revision_and_exact_total(self):
		accepted = self.accepted()
		self.draft(title="Another offer")
		offers.revise(accepted["name"], self.key)
		page = offers.get_offers(self.deal.name, offset=2, limit=1)
		self.assertEqual(page["total"], 3)
		self.assertFalse(page["has_more"])
		self.assertEqual(page["offers"][0]["name"], accepted["name"])
		self.assertFalse(page["offers"][0]["is_current"])

	def test_issued_preview_uses_frozen_currency_after_native_link_rewrite(self):
		accepted = self.accepted()
		# Native Link renames operate outside Document.save. Model that rewrite on
		# this one synthetic row; the customer-visible issued revision must survive.
		frappe.db.set_value("CRM Offer", accepted["name"], "currency", "MXN", update_modified=False)
		html = offers.preview(accepted["name"])["html"]
		self.assertIn("53.99 USD", html)
		self.assertNotIn("MXN", html)
		self.assertEqual(offers.get_offer(accepted["name"])["currency"], "USD")

	def test_claimed_amounts_and_blank_decision_provenance_are_rejected(self):
		with self.assertRaises(frappe.ValidationError):
			self.draft(net_total=1)
		draft = self.draft()
		issued = offers.issue(draft["name"], str(draft["modified"]))
		with self.assertRaises(frappe.ValidationError):
			offers.record_decision(issued["name"], "Accepted", "Email", " ", str(issued["modified"]))


class TestOfferConcurrency(TestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		pipeline = frappe.get_doc("CRM Pipeline", "legacy-sales")
		status = next(
			row.status
			for row in pipeline.stages
			if frappe.db.get_value("CRM Deal Status", row.status, "type") == "Open" and not row.archived
		)
		currency = frappe.db.get_single_value("FCRM Settings", "currency") or "USD"
		self.deal = frappe.get_doc(
			{
				"doctype": "CRM Deal",
				"pipeline": pipeline.name,
				"status": status,
				"deal_owner": "Administrator",
				"currency": currency,
				"expected_deal_value": 100,
				"expected_closure_date": add_days(nowdate(), 14),
			}
		).insert()
		self.values = {
			"title": "Concurrent " + uuid4().hex,
			"currency": currency,
			"valid_until": add_days(nowdate(), 14),
			"products": [{"product_name": "Service", "qty": 1, "rate": 100}],
		}
		frappe.db.commit()  # nosemgrep: isolated synthetic two-connection fixture

	def tearDown(self):
		frappe.db.rollback()
		frappe.set_user("Administrator")
		names = frappe.get_all("CRM Offer", filters={"deal": self.deal.name}, pluck="name")
		if names:
			frappe.db.delete("CRM Products", {"parenttype": "CRM Offer", "parent": ["in", names]})
			frappe.db.delete("Version", {"ref_doctype": "CRM Offer", "docname": ["in", names]})
			frappe.db.delete("CRM Offer", {"name": ["in", names]})
		frappe.delete_doc("CRM Deal", self.deal.name, force=True)
		frappe.db.commit()  # nosemgrep: remove only this test's committed fixture

	def race(self, writer_action, reader_action):
		"""Retain an aborted request, then model one explicit caller retry.

		MariaDB snapshot isolation can refuse a current locking read with 1020;
		Frappe exposes that as QueryDeadlockError. The HTTP boundary rolls back,
		and Offers retains the exact command for the user's Retry action. This
		does not install or imply an automatic retry in the API or a scheduler.
		"""
		site, sites_path = frappe.local.site, frappe.local.sites_path
		locked, snapshot = Event(), Event()
		snapshot_isolation = bool(frappe.db.sql("SELECT @@innodb_snapshot_isolation")[0][0])

		def run(writer, *, retry=False):
			frappe.init(site=site, sites_path=sites_path)
			frappe.connect()
			try:
				frappe.set_user("Administrator")
				frappe.flags.in_test = True
				if writer:
					service._deal(self.deal.name, write=True, lock=True)
					locked.set()
					if not snapshot.wait(15):
						raise AssertionError("Reader did not establish its old snapshot")
					result = writer_action()
				elif not retry:
					if not locked.wait(15):
						raise AssertionError("Writer did not acquire the deal fence")
					frappe.db.sql("SELECT COUNT(*) FROM `tabCRM Offer` WHERE deal=%s", self.deal.name)
					snapshot.set()
					result = reader_action()  # waits for writer, retaining the old RR view
				else:
					result = reader_action()  # a new request using the unchanged command
				frappe.db.commit()  # nosemgrep: emulate each isolated request's commit
				return result, {"outcome": "committed"}
			except frappe.QueryDeadlockError as error:
				# Never continue inside the aborted transaction. A second failure or
				# a writer deadlock is unexpected and remains a failing test.
				frappe.db.rollback()
				if writer or retry:
					raise
				native_args = getattr(error.args[0], "args", ()) if error.args else ()
				return None, {
					"outcome": "aborted",
					"error": type(error).__name__,
					"errno": native_args[0] if native_args else None,
				}
			except Exception:
				frappe.db.rollback()
				raise
			finally:
				frappe.destroy()

		with ThreadPoolExecutor(max_workers=2) as pool:
			writer, reader = pool.submit(run, True), pool.submit(run, False)
			first, writer_attempt = writer.result(timeout=45)
			second, reader_attempt = reader.result(timeout=45)
			attempts = [reader_attempt]
			self.assertEqual(writer_attempt, {"outcome": "committed"})
			self.assertEqual(
				reader_attempt,
				{"outcome": "aborted", "error": "QueryDeadlockError", "errno": 1020}
				if snapshot_isolation
				else {"outcome": "committed"},
			)
			if reader_attempt["outcome"] == "aborted":
				# Both original connections are closed and the writer is committed
				# before the caller issues a single fresh request.
				second, retry_attempt = pool.submit(run, False, retry=True).result(timeout=45)
				self.assertEqual(retry_attempt, {"outcome": "committed"})
				attempts.append(retry_attempt)
		frappe.db.rollback()
		# Keep the rejected attempt visible in native evidence; never print SQL,
		# document identifiers, payloads or arbitrary exception messages.
		print(f"Offer race reader request outcomes: {attempts}")
		return first, second

	def test_waiting_retry_sees_newly_committed_offer_instead_of_duplicate_insert(self):
		request = uuid4().hex

		def create():
			return offers.save_draft(self.deal.name, self.values, request_id=request)["name"]

		first, replay = self.race(create, create)
		self.assertEqual(first, replay)
		self.assertEqual(frappe.db.count("CRM Offer", {"deal": self.deal.name}), 1)

	def test_waiting_decision_cannot_accept_revision_superseded_after_its_snapshot(self):
		draft = offers.save_draft(self.deal.name, self.values, request_id=uuid4().hex)
		issued = offers.issue(draft["name"], str(draft["modified"]))
		frappe.db.commit()  # nosemgrep: publish the issued fixture to both requests

		def decide():
			try:
				offers.record_decision(
					issued["name"], "Accepted", "Email", "Old version decision", str(issued["modified"])
				)
			except frappe.ValidationError:
				return "blocked"
			return "incorrectly accepted"

		_, result = self.race(lambda: offers.revise(issued["name"], uuid4().hex)["name"], decide)
		self.assertEqual(result, "blocked")
		self.assertEqual(frappe.db.get_value("CRM Offer", issued["name"], "status"), "Issued")
		self.assertEqual(frappe.db.count("CRM Offer", {"deal": self.deal.name}), 2)


class TestOfferERP(OfferFixture, IntegrationTestCase):
	def setUp(self):
		super().setUp()
		self.assertIn(
			"erpnext", frappe.get_installed_apps(), "Run this module in the full-graph native environment"
		)
		self.make_fixture()
		self.assertTrue(
			frappe.get_meta("CRM Product").has_field("erpnext_item_code"),
			"Enable same-site ERPNext CRM Settings before taking the test transaction baseline",
		)
		frappe.db.set_single_value("ERPNext CRM Settings", {"enabled": 0, "is_erpnext_in_different_site": 0})
		self.company = frappe.get_doc(
			{
				"doctype": "Company",
				"company_name": "Offer ERP " + self.key,
				"abbr": self.key[:5].upper(),
				"default_currency": "USD",
				"country": "United States",
				"chart_of_accounts": "Standard",
			}
		).insert()
		# Native US company setup creates a default sales tax template. This
		# scenario explicitly configures untaxed service prices in its own company;
		# a separate test below restores that native tax to verify financial drift.
		self.default_tax_templates = frappe.get_all(
			"Sales Taxes and Charges Template",
			filters={"company": self.company.name, "is_default": 1},
			pluck="name",
		)
		for name in self.default_tax_templates:
			template = frappe.get_doc("Sales Taxes and Charges Template", name)
			template.is_default = 0
			template.save()
		self.price_list = frappe.get_doc(
			{
				"doctype": "Price List",
				"price_list_name": "Offers " + self.key,
				"currency": "USD",
				"selling": 1,
				"enabled": 1,
			}
		).insert()
		self.customer_group = frappe.get_doc(
			{
				"doctype": "Customer Group",
				"customer_group_name": "Offer customers " + self.key,
				"parent_customer_group": "All Customer Groups",
				"is_group": 0,
			}
		).insert()
		self.customer = frappe.get_doc(
			{
				"doctype": "Customer",
				"customer_name": "Offer customer " + self.key,
				"customer_type": "Individual",
				"customer_group": self.customer_group.name,
				"territory": "All Territories",
				"default_price_list": self.price_list.name,
			}
		).insert()
		self.item = frappe.get_doc(
			{
				"doctype": "Item",
				"item_code": "OFFER-" + self.key,
				"item_name": "Offer service",
				"item_group": "All Item Groups",
				"stock_uom": "Nos",
				"is_stock_item": 0,
				"is_sales_item": 1,
			}
		).insert()
		self.price = frappe.get_doc(
			{
				"doctype": "Item Price",
				"item_code": self.item.name,
				"price_list": self.price_list.name,
				"currency": "USD",
				"selling": 1,
				"price_list_rate": 100,
				"uom": "Nos",
			}
		).insert()
		self.product = frappe.get_doc(
			{
				"doctype": "CRM Product",
				"product_code": "OFFER-CRM-" + self.key,
				"product_name": "Offer service",
				"standard_rate": 100,
				"erpnext_item_code": self.item.name,
			}
		).insert()
		self.deal.db_set("erpnext_customer", self.customer.name)
		frappe.db.set_single_value(
			"ERPNext CRM Settings", {"enabled": 1, "erpnext_company": self.company.name}
		)
		frappe.db.set_single_value("Stock Settings", "auto_insert_price_list_rate_if_missing", 0)
		self.values["products"] = [
			{
				"product_code": self.product.name,
				"product_name": "Offer service",
				"qty": 1,
				"rate": 100,
				"discount_percentage": 0,
			}
		]

	def tearDown(self):
		frappe.set_user("Administrator")
		super().tearDown()

	def test_native_preview_and_replay_create_one_linked_draft_without_repricing_catalog(self):
		accepted = self.accepted()
		price_before = self.price.price_list_rate
		preview = offers.preview_erp(accepted["name"])
		self.assertEqual(preview["grand_total"], 100)
		self.assertFalse(preview["financial_drift"])
		self.assertEqual(frappe.db.count("Quotation", {"crm_deal": self.deal.name}), 0)
		created = offers.create_erp_quotation(accepted["name"], preview["review_hash"])
		replay = offers.create_erp_quotation(accepted["name"], preview["review_hash"])
		self.assertEqual(created["quotation"], replay["quotation"])
		self.assertTrue(replay["already_existed"])
		quotation = frappe.get_doc("Quotation", created["quotation"])
		self.assertEqual(
			(quotation.docstatus, quotation.crm_deal, quotation.party_name, quotation.grand_total),
			(0, self.deal.name, self.customer.name, 100),
		)
		self.assertIn(accepted["name"], quotation.terms)
		self.assertIn(accepted["terms_hash"], quotation.terms)
		self.assertEqual(frappe.db.count("Quotation", {"crm_deal": self.deal.name}), 1)
		self.assertEqual(frappe.db.get_value("Item Price", self.price.name, "price_list_rate"), price_before)

	def test_handoff_works_after_erpnext_removed_the_quotation_deal_field(self):
		# ERPNext's remove_frappe_crm_custom_fields drops Quotation.crm_deal when its
		# own CRM sync is off; the offer's erp_quotation link stays authoritative.
		from frappe.model.meta import Meta

		has_field = Meta.has_field

		def without_quotation_deal(meta, fieldname):
			return (
				False if (meta.name, fieldname) == ("Quotation", "crm_deal") else has_field(meta, fieldname)
			)

		accepted = self.accepted()
		with patch.object(Meta, "has_field", without_quotation_deal):
			preview = offers.preview_erp(accepted["name"])
			created = offers.create_erp_quotation(accepted["name"], preview["review_hash"])
		self.assertEqual(
			frappe.db.get_value("CRM Offer", accepted["name"], "erp_quotation"), created["quotation"]
		)
		self.assertFalse(frappe.db.get_value("Quotation", created["quotation"], "crm_deal"))

	def test_current_price_change_invalidates_review_then_requires_drift_evidence(self):
		accepted = self.accepted()
		preview = offers.preview_erp(accepted["name"])
		self.price.db_set("price_list_rate", 125)
		with self.assertRaises(frappe.TimestampMismatchError):
			offers.create_erp_quotation(accepted["name"], preview["review_hash"])
		self.assertEqual(frappe.db.count("Quotation", {"crm_deal": self.deal.name}), 0)
		preview = offers.preview_erp(accepted["name"])
		self.assertTrue(preview["financial_drift"])
		self.assertEqual(preview["total_difference"], 25)
		with self.assertRaises(frappe.ValidationError):
			offers.create_erp_quotation(accepted["name"], preview["review_hash"])
		created = offers.create_erp_quotation(
			accepted["name"],
			preview["review_hash"],
			"ERP price changed; request customer approval of the new quotation.",
		)
		self.assertEqual(frappe.db.get_value("Quotation", created["quotation"], "grand_total"), 125)
		self.assertEqual(offers.get_offer(accepted["name"])["net_total"], 100)

	def test_native_tax_template_is_included_in_reviewed_drift(self):
		self.assertTrue(self.default_tax_templates, "Native US Company must create its tax fixture")
		template = frappe.get_doc("Sales Taxes and Charges Template", self.default_tax_templates[0])
		template.is_default = 1
		template.save()
		accepted = self.accepted()
		preview = offers.preview_erp(accepted["name"])
		self.assertEqual((preview["net_total"], preview["taxes"], preview["grand_total"]), (100, 6, 106))
		self.assertEqual(preview["total_difference"], 6)
		self.assertTrue(preview["financial_drift"])
		with self.assertRaises(frappe.ValidationError):
			offers.create_erp_quotation(accepted["name"], preview["review_hash"])
		self.assertEqual(frappe.db.count("Quotation", {"crm_deal": self.deal.name}), 0)

	def test_disabled_item_invalidates_preview(self):
		accepted = self.accepted()
		preview = offers.preview_erp(accepted["name"])
		self.item.db_set("disabled", 1)
		with self.assertRaises(frappe.ValidationError):
			offers.create_erp_quotation(accepted["name"], preview["review_hash"])
		self.assertEqual(frappe.db.count("Quotation", {"crm_deal": self.deal.name}), 0)

	def test_changed_customer_invalidates_the_reviewed_binding(self):
		accepted = self.accepted()
		preview = offers.preview_erp(accepted["name"])
		customer = frappe.get_doc(
			{
				"doctype": "Customer",
				"customer_name": "Different offer customer " + self.key,
				"customer_type": "Individual",
				"customer_group": self.customer_group.name,
				"territory": "All Territories",
				"default_price_list": self.price_list.name,
			}
		).insert()
		self.deal.db_set("erpnext_customer", customer.name)
		with self.assertRaises(frappe.TimestampMismatchError):
			offers.create_erp_quotation(accepted["name"], preview["review_hash"])
		self.assertEqual(frappe.db.count("Quotation", {"crm_deal": self.deal.name}), 0)

	def test_review_token_is_not_transferable_to_another_deal_authorized_actor(self):
		accepted = self.accepted()
		preview = offers.preview_erp(accepted["name"])
		frappe.set_user(self.user)
		self.assertEqual(offers.get_offer(accepted["name"])["status"], "Accepted")
		with self.assertRaises(frappe.TimestampMismatchError):
			offers.create_erp_quotation(accepted["name"], preview["review_hash"])
		frappe.set_user("Administrator")
		self.assertEqual(frappe.db.count("Quotation", {"crm_deal": self.deal.name}), 0)

	def test_future_review_timestamp_is_not_fresh(self):
		accepted = self.accepted()
		preview = offers.preview_erp(accepted["name"])
		frappe.db.set_value(
			"CRM Offer",
			accepted["name"],
			"erp_preview_at",
			add_to_date(now_datetime(), minutes=1),
			update_modified=False,
		)
		with self.assertRaises(frappe.TimestampMismatchError):
			offers.create_erp_quotation(accepted["name"], preview["review_hash"])
		self.assertEqual(frappe.db.count("Quotation", {"crm_deal": self.deal.name}), 0)

	def test_wire_preserves_zero_payable_and_obeys_native_rounding_policy(self):
		from crm.integrations.erpnext.offers import _wire

		# Presenter regression, using the native document's rounding-policy method.
		# The manually supplied totals are not a claim about ERP tax calculation.
		quotation = frappe.new_doc("Quotation")
		quotation.update(
			{
				"currency": "USD",
				"company": self.company.name,
				"party_name": self.customer.name,
				"grand_total": 0.4,
				"net_total": 0.4,
				"rounded_total": 0,
				"total_taxes_and_charges": 0,
				"disable_rounded_total": 0,
			}
		)
		quotation.append(
			"items", {"item_code": self.item.name, "qty": 1, "rate": 0.4, "amount": 0.4, "uom": "Nos"}
		)
		offer = frappe._dict(net_total=0.4, products=[frappe._dict(qty=1, net_amount=0.4)])
		frappe.db.set_single_value("Global Defaults", "disable_rounded_total", 0)
		wire = _wire(offer, quotation)
		self.assertTrue(wire["rounding_applied"])
		self.assertEqual(wire["payable_total"], 0)
		self.assertEqual(wire["total_difference"], -0.4)
		self.assertTrue(wire["financial_drift"])
		quotation.disable_rounded_total = 1
		frappe.db.set_single_value("Global Defaults", "disable_rounded_total", 1)
		wire = _wire(offer, quotation)
		self.assertFalse(wire["rounding_applied"])
		self.assertEqual(wire["payable_total"], 0.4)
		self.assertFalse(wire["financial_drift"])

	def test_price_auto_write_settings_block_preview_and_leave_item_price_untouched(self):
		accepted = self.accepted()
		frappe.db.set_single_value("Stock Settings", "auto_insert_price_list_rate_if_missing", 1)
		with self.assertRaises(frappe.ValidationError):
			offers.preview_erp(accepted["name"])
		self.assertEqual(frappe.db.get_value("Item Price", self.price.name, "price_list_rate"), 100)
		self.assertEqual(frappe.db.count("Quotation", {"crm_deal": self.deal.name}), 0)


class TestOfferFollowUp(OfferFixture, IntegrationTestCase):
	def setUp(self):
		super().setUp()
		self.enterContext(patch("frappe.sendmail"))
		self.enterContext(patch("frappe.enqueue"))
		self.enterContext(patch("frappe.publish_realtime"))
		self.enterContext(
			patch("requests.sessions.Session.request", side_effect=AssertionError("No provider calls"))
		)
		self.make_fixture()
		draft = self.draft()
		self.issued = offers.issue(draft["name"], str(draft["modified"]))
		self.pin = follow_up.snapshot(self.issued["name"])

	def tearDown(self):
		frappe.set_user("Administrator")
		super().tearDown()

	def run_followup(self, **changes):
		args = {key: self.pin[key] for key in ("revision", "terms_hash", "conversation", "generation")}
		return follow_up.reconcile(self.pin["offer"], **{**args, "due_hours": 24, **changes})

	def task(self, result):
		return frappe.get_doc("CRM Task", result["task"])

	def test_retry_and_new_run_keep_one_task_date_owner_and_native_next_activity(self):
		first, replay = self.run_followup(), self.run_followup()
		self.assertEqual(first["reason"], "task_created")
		self.assertEqual(replay["reason"], "task_open")
		self.assertTrue(replay["active"])
		self.assertEqual(first["task"], replay["task"])
		self.assertEqual(first["due_date"], replay["due_date"])
		self.assertEqual(first["owner"], self.user)
		task = self.task(first)
		self.assertEqual(task.automation_occurrence, self.issued["name"])
		self.assertIn("/app/crm-offer/" + self.issued["name"], task.description)
		self.assertEqual(task.reference_docname, self.deal.name)
		self.assertEqual(frappe.db.count("CRM Task", {"automation_slot": task.automation_slot}), 1)
		self.deal.reload()
		self.assertEqual(str(self.deal.next_activity_task), first["task"])

	def test_decision_closes_only_unchanged_automated_task(self):
		first = self.run_followup()
		offers.record_decision(
			self.issued["name"], "Accepted", "Email", "Accepted exact revision", str(self.issued["modified"])
		)
		result = self.run_followup()
		self.assertFalse(result["active"])
		self.assertEqual(result["reason"], "accepted")
		self.assertEqual(self.task(first).status, "Canceled")
		self.assertEqual(self.run_followup()["reason"], "task_settled")

	def test_rejected_or_expired_before_first_effect_creates_nothing(self):
		offers.record_decision(
			self.issued["name"], "Rejected", "Phone", "Declined exact revision", str(self.issued["modified"])
		)
		self.assertEqual(self.run_followup()["reason"], "rejected")
		self.assertFalse(self.run_followup()["task"])
		draft = self.draft()
		issued = offers.issue(draft["name"], str(draft["modified"]))
		self.pin = follow_up.snapshot(issued["name"])
		with patch("crm.offers.service.nowdate", return_value=add_days(nowdate(), 20)):
			self.assertEqual(self.run_followup()["reason"], "expired")

	def test_new_revision_stops_old_obligation_and_new_run_pins_new_revision(self):
		old = self.run_followup()
		draft = offers.revise(self.issued["name"], uuid4().hex)
		self.assertEqual(self.run_followup()["reason"], "superseded")
		self.assertEqual(self.task(old).status, "Canceled")
		issued = offers.issue(draft["name"], str(draft["modified"]))
		self.pin = follow_up.snapshot(issued["name"])
		new = self.run_followup()
		self.assertNotEqual(old["task"], new["task"])
		self.assertEqual(self.task(new).automation_occurrence, issued["name"])

	def test_completed_canceled_and_in_progress_tasks_never_reopen(self):
		first = self.run_followup()
		for status in ("In Progress", "Done", "Canceled"):
			task = self.task(first)
			task.status = status
			task.save()
			result = self.run_followup()
			self.assertFalse(result["active"])
			self.assertEqual(self.task(first).status, status)
			self.assertEqual(result["task"], first["task"])

	def test_human_edit_survives_terminal_offer_and_new_revision(self):
		first = self.run_followup()
		task = self.task(first)
		task.description = "<p>Seller's own plan</p>"
		task.save()
		offers.record_decision(
			self.issued["name"], "Accepted", "Email", "Confirmed", str(self.issued["modified"])
		)
		self.assertEqual(self.run_followup()["reason"], "task_takeover")
		self.assertEqual(self.task(first).status, "Todo")
		draft = offers.revise(self.issued["name"], uuid4().hex)
		issued = offers.issue(draft["name"], str(draft["modified"]))
		self.pin = follow_up.snapshot(issued["name"])
		self.assertEqual(self.run_followup()["reason"], "task_takeover")
		self.assertEqual(self.task(first).description, "<p>Seller's own plan</p>")

	def test_missing_owner_requires_explicit_permitted_fallback(self):
		self.deal.deal_owner = None
		self.deal.save()
		with self.assertRaises(frappe.ValidationError):
			self.run_followup()
		result = self.run_followup(fallback_owner="Administrator")
		self.assertEqual(result["owner"], "Administrator")

	def test_wrong_company_and_executor_denial_cannot_create_task(self):
		with self.assertRaises(frappe.PermissionError):
			self.run_followup(company="Wrong scope")
		outsider = frappe.get_doc(
			{
				"doctype": "User",
				"email": f"no-offer-{self.key}@example.invalid",
				"first_name": "No role",
				"send_welcome_email": 0,
			}
		).insert()
		with self.assertRaises(frappe.PermissionError):
			self.run_followup(executor=outsider.name)
		self.assertFalse(frappe.db.exists("CRM Task", {"reference_docname": self.deal.name}))

	def test_bad_pin_and_bad_hours_refuse_effect(self):
		for changes in (
			{"revision": 999},
			{"terms_hash": "different"},
			{"due_hours": True},
			{"due_hours": 721},
		):
			with self.assertRaises(frappe.ValidationError):
				self.run_followup(**changes)

	def test_masked_offer_scope_blocks_instead_of_reading_hidden_value(self):
		# The caller is Administrator; the executor must independently be allowed
		# to read every obligation field. Warm its unmasked metadata first.
		self.assertTrue(follow_up.snapshot(self.issued["name"], executor=self.user)["active"])
		setter = make_property_setter("CRM Offer", "terms_hash", "mask", 1, "Check")
		try:
			frappe.clear_cache(doctype="CRM Offer")
			with self.assertRaises(frappe.PermissionError):
				self.run_followup(executor=self.user)
			self.assertEqual(frappe.session.user, "Administrator")
			self.assertFalse(frappe.db.exists("CRM Task", {"reference_docname": self.deal.name}))
		finally:
			frappe.delete_doc("Property Setter", setter.name)
			frappe.clear_cache(doctype="CRM Offer")

	def test_closed_native_deal_stops_before_task(self):
		won = frappe.get_doc(
			{
				"doctype": "CRM Deal Status",
				"deal_status": "Follow-up Won " + self.key,
				"type": "Won",
				"probability": 100,
			}
		).insert()
		self.pipeline.append("stages", {"status": won.name, "probability": 100})
		self.pipeline.save()
		self.deal.status, self.deal.deal_value = won.name, 100
		self.deal.save()
		self.assertEqual(self.run_followup()["reason"], "deal_closed")
		self.assertFalse(frappe.db.exists("CRM Task", {"reference_docname": self.deal.name}))

	def test_native_savepoint_rollback_discards_task_before_exact_retry(self):
		frappe.db.savepoint("offer_task_effect")
		first = self.run_followup()
		frappe.db.rollback(save_point="offer_task_effect")
		self.assertFalse(frappe.db.exists("CRM Task", first["task"]))
		second = self.run_followup()
		self.assertEqual(self.run_followup()["task"], second["task"])

	def test_explicit_conversation_generation_takeover_stops_without_message(self):
		account = secrets.token_hex(32)
		origin = "https://follow-up.example.invalid"
		channel = webchat._mark(
			frappe.get_doc(
				{
					"doctype": webchat.CHANNEL,
					"name": account,
					"account_id": account,
					"binding_key": webchat._key(account, origin),
					"label": "Test follow-up",
					"profile": account,
					"public_origin": origin,
					"enabled": 1,
				}
			)
		).insert(ignore_permissions=True, set_name=account)
		thread = conversations.get_or_create(
			"Webchat",
			channel.name,
			secrets.token_hex(32),
			reference_doctype="CRM Deal",
			reference_name=self.deal.name,
		)
		self.pin = follow_up.snapshot(self.issued["name"], conversation=thread.name)
		conversations.apply_control(thread.name, "take", thread.generation, uuid4().hex)
		result = self.run_followup()
		self.assertEqual(result["reason"], "takeover")
		self.assertFalse(result["task"])

	def test_other_deal_conversation_is_never_inferred_or_allowed(self):
		# Reuse a permitted native Webchat channel, but an explicitly wrong deal.
		account, origin = secrets.token_hex(32), "https://other-follow-up.example.invalid"
		webchat._mark(
			frappe.get_doc(
				{
					"doctype": webchat.CHANNEL,
					"name": account,
					"account_id": account,
					"binding_key": webchat._key(account, origin),
					"label": "Wrong deal",
					"profile": account,
					"public_origin": origin,
					"enabled": 1,
				}
			)
		).insert(ignore_permissions=True, set_name=account)
		thread = conversations.get_or_create(
			"Webchat",
			account,
			secrets.token_hex(32),
			reference_doctype="CRM Deal",
			reference_name=self.other.name,
		)
		with self.assertRaises(frappe.PermissionError):
			follow_up.snapshot(self.issued["name"], conversation=thread.name)


class TestOfferFollowUpConcurrency(TestCase):
	"""Manual restart after a rejected worker attempt, not automatic scheduling.

	The shared race helper fully aborts/closes a stale request before one fresh
	caller invocation. These tests prove recovery of the same pinned obligation;
	deployment of an owning runtime's retry policy remains outside this module.
	"""

	race = TestOfferConcurrency.race

	def setUp(self):
		self.enterContext(patch("frappe.sendmail"))
		self.enterContext(patch("frappe.enqueue"))
		self.enterContext(patch("frappe.publish_realtime"))
		TestOfferConcurrency.setUp(self)
		draft = offers.save_draft(self.deal.name, self.values, request_id=uuid4().hex)
		self.issued = offers.issue(draft["name"], str(draft["modified"]))
		self.pin = follow_up.snapshot(self.issued["name"])
		frappe.db.commit()  # nosemgrep: publish only the synthetic test fixture

	def tearDown(self):
		frappe.db.rollback()
		frappe.set_user("Administrator")
		for name in frappe.get_all("CRM Task", filters={"reference_docname": self.deal.name}, pluck="name"):
			frappe.delete_doc("CRM Task", name, force=True)
		frappe.db.commit()  # nosemgrep: remove only this test's committed task fixtures
		TestOfferConcurrency.tearDown(self)

	def create(self):
		return follow_up.reconcile(
			self.pin["offer"], revision=self.pin["revision"], terms_hash=self.pin["terms_hash"], due_hours=24
		)

	def test_competing_runs_reuse_one_committed_canonical_task(self):
		first, second = self.race(self.create, self.create)
		self.assertEqual(first["reason"], "task_created")
		self.assertEqual(second["reason"], "task_open")
		self.assertTrue(second["active"])
		self.assertEqual(first["task"], second["task"])
		self.assertEqual(frappe.db.count("CRM Task", {"reference_docname": self.deal.name}), 1)

	def test_waiting_followup_observes_newly_committed_decision(self):
		def accept():
			return offers.record_decision(
				self.issued["name"],
				"Accepted",
				"Phone",
				"Confirmed current version",
				str(self.issued["modified"]),
			)

		_, result = self.race(accept, self.create)
		self.assertEqual(result["reason"], "accepted")
		self.assertFalse(result["task"])

	def test_waiting_followup_observes_newly_committed_revision(self):
		_, result = self.race(lambda: offers.revise(self.issued["name"], uuid4().hex), self.create)
		self.assertEqual(result["reason"], "superseded")
		self.assertFalse(result["task"])


def token_of(state):
	return state["url"].rsplit("/", 1)[1]


class TestOfferShare(OfferFixture, IntegrationTestCase):
	def setUp(self):
		super().setUp()
		self.make_fixture()
		cache = frappe.cache()
		stale = cache.keys(share._key("*"))
		if stale:
			cache.delete(*stale)
		self.ip = "203.0.113.10"
		frappe.local.request_ip = self.ip

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.local.request_ip = None
		super().tearDown()

	def issued(self, **overrides):
		draft = self.draft(**overrides)
		return offers.issue(draft["name"], str(draft["modified"]))

	def shared(self, **overrides):
		issued = self.issued(**overrides)
		return issued, offers.share_link(issued["name"])

	def as_guest(self):
		frappe.set_user("Guest")

	# Token lifecycle --------------------------------------------------------

	def test_draft_cannot_be_shared_and_issued_link_is_stable_until_rotated(self):
		draft = self.draft()
		with self.assertRaises(frappe.ValidationError):
			offers.share_link(draft["name"])
		issued, state = self.shared()
		token = token_of(state)
		self.assertGreaterEqual(len(token), 40)
		self.assertEqual(offers.share_link(issued["name"])["url"], state["url"])
		stored = frappe.get_doc("CRM Offer Link", {"offer": issued["name"]})
		self.assertNotEqual(stored.token_hash, token)
		self.assertEqual(share.resolve(token).offer, issued["name"])
		rotated = offers.share_link(issued["name"], rotate=1)
		self.assertNotEqual(rotated["url"], state["url"])
		self.assertIsNone(share.resolve(token))
		self.assertEqual(share.resolve(token_of(rotated)).offer, issued["name"])

	def test_garbage_tokens_resolve_to_nothing_without_raising(self):
		for token in (None, "", "x", "a" * 500, "ñ" * 40, "../../etc/passwd" * 3, 12345):
			self.assertIsNone(share.resolve(token))
		self.as_guest()
		with self.assertRaises(frappe.DoesNotExistError):
			share.record_view("not-a-real-token-but-long-enough-0000")

	def test_offer_link_rows_cannot_be_written_outside_the_share_service(self):
		issued, _state = self.shared()
		link = frappe.get_doc("CRM Offer Link", {"offer": issued["name"]})
		link.view_count = 99
		with self.assertRaises(frappe.PermissionError):
			link.save(ignore_permissions=True)

	def test_restricted_user_cannot_share_another_deals_offer(self):
		issued, _state = self.shared()
		frappe.set_user(self.user)
		other = frappe.get_doc("CRM Deal", self.other.name)
		self.assertFalse(other.has_permission("read"))
		frappe.set_user("Administrator")
		draft = offers.save_draft(self.other.name, self.values, request_id=self.key + "o")
		other_issued = offers.issue(draft["name"], str(draft["modified"]))
		frappe.set_user(self.user)
		with self.assertRaises(frappe.PermissionError):
			offers.share_link(other_issued["name"])
		with self.assertRaises(frappe.PermissionError):
			offers.get_share_state(other_issued["name"])
		with self.assertRaises(frappe.PermissionError):
			offers.reply_to_customer(other_issued["name"], "hello")
		self.assertTrue(offers.get_share_state(issued["name"])["url"])

	# Exposure contract -------------------------------------------------------

	def test_public_view_keys_are_frozen_and_hold_no_internal_fields(self):
		issued, state = self.shared()
		view = share.public_view(share.resolve(token_of(state)))
		self.assertEqual(set(view), share.PUBLIC_KEYS)
		for row in view["products"]:
			self.assertEqual(set(row), share.PUBLIC_LINE_KEYS)
		dumped = json.dumps(view, default=str)
		for secret in (self.user, issued["name"], self.deal.name, "erp_", "request_key", token_of(state)):
			self.assertNotIn(secret, dumped)

	def test_page_renders_only_the_issued_snapshot(self):
		issued, state = self.shared()
		# A native Link rewrite must not change what the customer reads.
		frappe.db.set_value(
			"CRM Products", {"parent": issued["name"]}, "product_name", "Rewritten after issue"
		)
		view = share.public_view(share.resolve(token_of(state)))
		self.assertEqual(view["products"][0]["product_name"], "Installation")
		self.assertEqual(view["net_total"], issued["net_total"])

	def test_customer_page_escapes_seller_and_customer_text(self):
		# Frappe sanitizes stored HTML; this proves the page itself escapes, whatever reaches it.
		payload = "<script>alert(1)</script><img src=x onerror=alert(2)>"
		_issued, state = self.shared()
		token = token_of(state)
		real = share.public_view

		def hostile(link):
			view = real(link)
			view.update(title=payload, terms=payload, customer_name=payload, seller_company=payload)
			view["products"][0]["product_name"] = payload
			view["messages"] = [
				{"from_customer": True, "author": "", "message": payload, "at": "2026-10-05 10:00:00"}
			]
			return view

		frappe.local.form_dict = frappe._dict(token=token)
		with patch.object(share, "public_view", hostile):
			html = frappe.get_template("crm/www/crm_offer.html").render(self.page_context(token))
		self.assertNotIn("<script>alert(1)</script>", html)
		self.assertNotIn("<img src=x", html)
		self.assertIn("&lt;script&gt;alert(1)", html)
		self.as_guest()
		share.post_message(token, "a < b & <b>bold</b>")
		frappe.set_user("Administrator")
		comments = frappe.get_all(
			"Comment", filters={"reference_name": self.deal.name, "comment_type": "Info"}, pluck="content"
		)
		self.assertTrue(any("&lt;b&gt;bold" in c for c in comments))

	def page_context(self, token):
		from crm.www import crm_offer

		context = frappe._dict()
		# Outside a request, frappe.local has no response headers unless an earlier test made them.
		frappe.local.response_headers = getattr(frappe.local, "response_headers", None) or Headers()
		crm_offer.get_context(context)
		return context

	def test_page_404s_for_unknown_token(self):
		from crm.www import crm_offer

		frappe.local.form_dict = frappe._dict(token="unknown-token-unknown-token-unknown")
		with self.assertRaises(frappe.DoesNotExistError):
			crm_offer.get_context(frappe._dict())

	# Guest decisions ----------------------------------------------------------

	def test_customer_accepts_with_typed_name_once_and_seller_sees_it(self):
		issued, state = self.shared()
		token = token_of(state)
		self.as_guest()
		with self.assertRaises(frappe.ValidationError):
			share.decide(token, "Accepted", issued["terms_hash"], signer_name="  ")
		view = share.decide(
			token, "Accepted", issued["terms_hash"], signer_name="María López", note="Adelante"
		)
		self.assertEqual(view["decision"], "Accepted")
		self.assertFalse(view["can_decide"])
		again = share.decide(token, "Accepted", issued["terms_hash"], signer_name="María López")
		self.assertEqual(again["decided_at"], view["decided_at"])
		frappe.set_user("Administrator")
		offer = frappe.get_doc("CRM Offer", issued["name"])
		self.assertEqual(
			(offer.status, offer.decision_channel, offer.decision_by), ("Accepted", "Online", "Guest")
		)
		evidence = json.loads(offer.decision_evidence)
		self.assertEqual((evidence["name"], evidence["ip"]), ("María López", self.ip))
		self.assertEqual(evidence["terms_hash"], offer.terms_hash)
		self.assertEqual(
			frappe.db.count(
				"Comment",
				{"reference_name": self.deal.name, "content": ["like", "%María López%"]},
			),
			1,
		)
		self.assertTrue(
			frappe.db.exists("CRM Notification", {"to_user": self.user, "notification_type_doc": offer.name})
		)
		seller = offers.get_share_state(offer.name)
		self.assertEqual(seller["online_decision"]["name"], "María López")
		self.assertTrue(offers.get_offer(offer.name)["capabilities"]["can_revise"])

	def test_decision_is_bound_to_the_terms_the_customer_read(self):
		issued, state = self.shared()
		self.as_guest()
		with self.assertRaises(frappe.ValidationError):
			share.decide(token_of(state), "Accepted", "0" * 64, signer_name="María")
		self.assertEqual(frappe.db.get_value("CRM Offer", issued["name"], "status"), "Issued")

	def test_reject_and_staff_cannot_claim_online_channel(self):
		issued, state = self.shared()
		with self.assertRaises(frappe.ValidationError):
			offers.record_decision(issued["name"], "Accepted", "Online", "claimed", str(issued["modified"]))
		self.as_guest()
		view = share.decide(token_of(state), "Rejected", issued["terms_hash"], note="Too expensive")
		self.assertEqual(view["decision"], "Rejected")
		with self.assertRaises(frappe.ValidationError):
			share.decide(token_of(state), "Accepted", issued["terms_hash"], signer_name="Changed mind")

	def test_expired_offer_reads_with_banner_but_refuses_decisions(self):
		issued, state = self.shared(valid_until=nowdate())
		token = token_of(state)
		self.as_guest()
		with patch("crm.offers.service.nowdate", return_value=add_days(nowdate(), 1)):
			view = share.public_view(share.resolve(token))
			self.assertEqual(view["status"], "Expired")
			self.assertFalse(view["can_decide"])
			with self.assertRaises(frappe.ValidationError):
				share.decide(token, "Accepted", issued["terms_hash"], signer_name="Late")
			self.assertEqual(
				share.post_message(token, "Can I get a new one?")["messages"][-1]["from_customer"], True
			)

	def test_decided_revision_keeps_its_decision_after_a_new_revision(self):
		issued, state = self.shared()
		old_token = token_of(state)
		self.as_guest()
		share.decide(old_token, "Rejected", issued["terms_hash"], note="Change qty")
		frappe.set_user("Administrator")
		revision = offers.revise(issued["name"], self.key)
		new = offers.issue(revision["name"], str(revision["modified"]))
		new_state = offers.share_link(new["name"])
		# The rejected revision keeps its decision; an issued-but-superseded one links forward.
		self.assertEqual(share.public_view(share.resolve(old_token))["decision"], "Rejected")
		self.assertEqual(share.public_view(share.resolve(token_of(new_state)))["status"], "Issued")

	def test_superseded_revision_never_reveals_the_newer_revisions_link(self):
		issued, state = self.shared()
		revision = offers.revise(issued["name"], self.key)
		new = offers.issue(revision["name"], str(revision["modified"]))
		new_token = token_of(offers.share_link(new["name"]))
		view = share.public_view(share.resolve(token_of(state)))
		self.assertEqual(view["status"], "Superseded")
		self.assertFalse(view["can_decide"])
		# A leaked old link must not hand out the current revision's capability.
		self.assertNotIn(new_token, json.dumps(view, default=str))
		self.as_guest()
		with self.assertRaises(frappe.ValidationError):
			share.decide(token_of(state), "Accepted", issued["terms_hash"], signer_name="Old page")

	def test_staff_cannot_act_as_the_customer(self):
		issued, state = self.shared()
		token = token_of(state)
		with self.assertRaises(frappe.PermissionError):
			share.decide(token, "Accepted", issued["terms_hash"], signer_name="Forged")
		with self.assertRaises(frappe.PermissionError):
			share.post_message(token, "Forged message")
		self.assertEqual(frappe.db.get_value("CRM Offer", issued["name"], "status"), "Issued")

	def test_read_only_staff_see_activity_but_not_the_link(self):
		from frappe.model.document import Document

		issued, state = self.shared()
		real = Document.has_permission

		def read_only(doc, permtype="read", *args, **kwargs):
			return False if permtype == "write" else real(doc, permtype, *args, **kwargs)

		with patch.object(Document, "has_permission", read_only):
			seen = offers.get_share_state(issued["name"])
		self.assertEqual(seen["url"], "")
		self.assertEqual(offers.get_share_state(issued["name"])["url"], state["url"])

	# Messages and views ---------------------------------------------------------

	def test_messages_round_trip_without_exposing_internal_deal_comments(self):
		issued, state = self.shared()
		token = token_of(state)
		frappe.get_doc(
			{
				"doctype": "Comment",
				"comment_type": "Comment",
				"reference_doctype": "CRM Deal",
				"reference_name": self.deal.name,
				"content": "Internal: margin is thin",
			}
		).insert()
		self.as_guest()
		with self.assertRaises(frappe.ValidationError):
			share.post_message(token, "x" * 2001)
		share.post_message(token, "¿Incluye instalación?")
		frappe.set_user("Administrator")
		reply = offers.reply_to_customer(issued["name"], "Sí, incluida.")
		self.assertEqual([m["from_customer"] for m in reply["messages"]], [True, False])
		view = share.public_view(share.resolve(token))
		self.assertEqual([m["message"] for m in view["messages"]], ["¿Incluye instalación?", "Sí, incluida."])
		self.assertNotIn("margin", json.dumps(view))

	def test_repeated_identical_messages_each_notify_the_seller(self):
		_issued, state = self.shared()
		self.as_guest()
		share.post_message(token_of(state), "¿Sigue disponible?")
		share.post_message(token_of(state), "¿Sigue disponible?")
		frappe.set_user("Administrator")
		self.assertEqual(
			frappe.db.count(
				"CRM Notification",
				{"to_user": self.user, "notification_type_doctype": "CRM Offer Message"},
			),
			2,
		)

	def test_views_are_throttled_per_ip_and_skip_staff(self):
		issued, state = self.shared()
		token = token_of(state)
		self.assertFalse(share.record_view(token)["counted"])
		self.as_guest()
		self.assertTrue(share.record_view(token)["counted"])
		self.assertFalse(share.record_view(token)["counted"])
		frappe.local.request_ip = "198.51.100.7"
		self.assertTrue(share.record_view(token)["counted"])
		frappe.set_user("Administrator")
		self.assertEqual(offers.get_share_state(issued["name"])["view_count"], 2)
		self.assertEqual(
			frappe.db.count("Comment", {"reference_name": self.deal.name, "content": ["like", "%opened%"]})
			+ frappe.db.count("Comment", {"reference_name": self.deal.name, "content": ["like", "%abrió%"]}),
			1,
		)
		self.assertEqual(
			str(frappe.db.get_value("CRM Offer", issued["name"], "modified")), str(issued["modified"])
		)

	# Rate limits ------------------------------------------------------------------

	def test_writes_are_rate_limited_per_token(self):
		_issued, state = self.shared()
		token = token_of(state)
		self.as_guest()
		limit = share.LIMITS["write-token"][0]
		for _ in range(limit):
			share.post_message(token, "hola")
		with self.assertRaises(frappe.RateLimitExceededError):
			share.post_message(token, "hola")

	def test_rate_limit_fails_closed_when_cache_errors(self):
		_issued, state = self.shared()
		self.as_guest()

		class Broken:
			def incrby(self, *args, **kwargs):
				raise ConnectionError("redis down")

		with patch("crm.offers.share.frappe.cache", return_value=Broken()):
			with self.assertRaises(frappe.RateLimitExceededError):
				share.post_message(token_of(state), "hola")

	def test_works_without_erpnext(self):
		with patch.object(service, "get_installed_apps", return_value=["frappe", "crm"]):
			issued, state = self.shared()
			self.as_guest()
			view = share.decide(token_of(state), "Accepted", issued["terms_hash"], signer_name="Ana")
			self.assertEqual(view["decision"], "Accepted")
			frappe.set_user("Administrator")
			self.assertFalse(offers.get_offer(issued["name"])["capabilities"]["can_erp"])


class TestOfferArithmetic(unittest.TestCase):
	def line(self, **values):
		return {
			"product_name": "Installation",
			"qty": 3,
			"rate": "19.995",
			"discount_percentage": 10,
			**values,
		}

	def test_rounds_each_commercial_line_before_summing_discount(self):
		result = calculate([self.line(), self.line(qty=1, rate="0.05", discount_percentage=10)])
		self.assertEqual(result["total"], 60.04)
		self.assertEqual(result["net_total"], 54.03)
		self.assertEqual(result["products"][0]["discount_amount"], 6)

	def test_whole_unit_currency_and_fully_discounted_service(self):
		result = calculate([self.line(qty=1, rate="100.5", discount_percentage=100)], precision=0)
		self.assertEqual(result["total"], 101)
		self.assertEqual(result["net_total"], 0)
		self.assertEqual(result["products"][0]["product_code"], "")

	def test_nonfinite_negative_boolean_and_excessive_values_are_rejected(self):
		for field, value in (
			("rate", "NaN"),
			("rate", "Infinity"),
			("qty", False),
			("qty", 0),
			("qty", -1),
			("rate", -1),
			("discount_percentage", 101),
			("rate", "1e50"),
			("qty", "0.00000000001"),
		):
			with self.subTest(field=field, value=value), self.assertRaises(ValueError):
				calculate([self.line(**{field: value})])

	def test_client_totals_and_arbitrary_fields_cannot_enter_calculation(self):
		for field in ("net_amount", "amount", "discount_amount", "doctype", "parent"):
			with self.subTest(field=field), self.assertRaises(ValueError):
				calculate([self.line(**{field: 1})])

	def test_empty_and_excessive_lines_and_overflow_fail(self):
		for lines in ([], [self.line()] * 101, [self.line(qty=1000000, rate=1000000000000)]):
			with self.assertRaises(ValueError):
				calculate(lines)

	def test_hash_binds_customer_terms_and_lines_but_not_workflow_metadata(self):
		proposal = {
			"deal": "D-1",
			"title": "Repair",
			"currency": "USD",
			"currency_precision": 2,
			"valid_until": "2030-01-01",
			"terms": "Seven days",
			**calculate([self.line()]),
		}
		before = digest(terms_snapshot(proposal))
		self.assertEqual(
			before,
			digest(terms_snapshot({**proposal, "status": "Accepted", "decision_by": "rep@example.invalid"})),
		)
		self.assertNotEqual(before, digest(terms_snapshot({**proposal, "terms": "Two days"})))
		self.assertNotEqual(before, digest(terms_snapshot({**proposal, "deal": "D-2"})))


class TestOfferReaderScope(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		if not frappe.db.exists("Role", offers_reader_scope.ASSISTANT_READER_ROLE):
			frappe.get_doc(
				{"doctype": "Role", "role_name": offers_reader_scope.ASSISTANT_READER_ROLE, "desk_access": 0}
			).insert(ignore_permissions=True)
		self.reader = self._user("reader", ["Sales User", offers_reader_scope.ASSISTANT_READER_ROLE])
		self.manager = self._user("manager", ["Sales User", "System Manager"])
		self.rep = self._user("rep", ["Sales User"])
		# No deal: the deal-following rule refuses it for everyone else.
		self.offer = frappe._dict(doctype="CRM Offer", name=f"OFFER-{uuid4().hex[:6]}", deal=None)

	def _user(self, label, roles):
		email = f"offer-{label}-{uuid4().hex[:8]}@example.com"
		user = frappe.get_doc(
			{"doctype": "User", "email": email, "first_name": label, "send_welcome_email": 0}
		)
		user.insert(ignore_permissions=True)
		user.add_roles(*roles)
		return email

	def test_reader_and_administrator_list_and_read_every_offer(self):
		for user in (self.reader, self.manager, "Administrator"):
			with self.subTest(user=user):
				# Evaluated for a user other than the session one, as the assistant does.
				self.assertEqual(offers_reader_scope.get_permission_query_conditions(user), "")
				for ptype in ("read", "select"):
					self.assertTrue(
						frappe.call(
							offers_reader_scope.has_permission, doc=self.offer, ptype=ptype, user=user
						)
					)

	def test_reader_never_writes_an_offer_outside_its_deal(self):
		for ptype in ("write", "create", "delete", "share", "submit", "cancel", "amend"):
			with self.subTest(ptype=ptype):
				self.assertFalse(
					frappe.call(
						offers_reader_scope.has_permission, doc=self.offer, ptype=ptype, user=self.reader
					)
				)
				self.assertFalse(offers_reader_scope.has_permission(self.offer, ptype, self.reader))

	def test_other_users_keep_following_the_deal(self):
		self.assertEqual(offers_reader_scope.get_permission_query_conditions(self.rep), "1=0")
		self.assertFalse(
			frappe.call(offers_reader_scope.has_permission, doc=self.offer, ptype="read", user=self.rep)
		)
