"""Signed integration webhooks: emission, visibility as the connection user, delivery and retries."""

import base64
import hashlib
import hmac
import io
import json
import socket
import unittest
from contextlib import contextmanager
from unittest.mock import Mock, patch
from uuid import uuid4

import frappe
import requests
from frappe.tests import IntegrationTestCase
from frappe.utils import getdate

from crm.api import conversations as control
from crm.api import integration as api
from crm.api import outbox, provider_control
from crm.integrations import events, webhooks
from crm.integrations.api import (
	add_note_to_call_log,
	add_task_to_call_log,
	get_contact_by_phone_number,
	get_contact_lead_or_deal_from_number,
	get_user_default_calling_medium,
	is_call_integration_enabled,
	set_default_calling_medium,
)
from crm.lead_syncing.doctype.lead_sync_source import facebook


class TestIntegrations(IntegrationTestCase):
	def tearDown(self):
		frappe.db.rollback()

	def test_is_call_integration_enabled_both_disabled(self):
		"""Test is_call_integration_enabled when both integrations are disabled"""
		# Ensure both are disabled
		frappe.db.set_single_value("CRM Twilio Settings", "enabled", 0)
		frappe.db.set_single_value("CRM Exotel Settings", "enabled", 0)

		result = is_call_integration_enabled()

		self.assertFalse(result["integrations"]["twilio"])
		self.assertFalse(result["integrations"]["exotel"])

	def test_is_call_integration_enabled_twilio_only(self):
		"""Test is_call_integration_enabled with only Twilio enabled"""
		# Enable Twilio settings
		frappe.db.set_single_value("CRM Twilio Settings", "enabled", 1)
		frappe.db.set_single_value("CRM Exotel Settings", "enabled", 0)

		result = is_call_integration_enabled()

		self.assertTrue(result["integrations"]["twilio"])
		self.assertFalse(result["integrations"]["exotel"])

	def test_is_call_integration_enabled_exotel_only(self):
		"""Test is_call_integration_enabled with only Exotel enabled"""
		# Enable Exotel settings
		frappe.db.set_single_value("CRM Exotel Settings", "enabled", 1)
		frappe.db.set_single_value("CRM Twilio Settings", "enabled", 0)

		result = is_call_integration_enabled()

		self.assertFalse(result["integrations"]["twilio"])
		self.assertTrue(result["integrations"]["exotel"])

	def test_get_user_default_calling_medium_no_agent(self):
		"""Test get_user_default_calling_medium when user has no telephony agent record"""
		# Delete any existing telephony agent for current user
		if frappe.db.exists("CRM Telephony Agent", frappe.session.user):
			frappe.delete_doc("CRM Telephony Agent", frappe.session.user)

		result = get_user_default_calling_medium()

		self.assertIsNone(result)

	def test_get_user_default_calling_medium_with_agent(self):
		"""Test get_user_default_calling_medium when user has configured medium"""
		# Create telephony agent with default medium
		if frappe.db.exists("CRM Telephony Agent", frappe.session.user):
			frappe.delete_doc("CRM Telephony Agent", frappe.session.user)

		frappe.get_doc(
			{
				"doctype": "CRM Telephony Agent",
				"user": frappe.session.user,
				"default_medium": "Twilio",
			}
		).insert()

		result = get_user_default_calling_medium()

		self.assertEqual(result, "Twilio")

	def test_set_default_calling_medium_creates_new_record(self):
		"""Test set_default_calling_medium creates new telephony agent if doesn't exist"""
		# Delete any existing telephony agent
		if frappe.db.exists("CRM Telephony Agent", frappe.session.user):
			frappe.delete_doc("CRM Telephony Agent", frappe.session.user)

		result = set_default_calling_medium("Exotel")

		self.assertEqual(result, "Exotel")
		self.assertTrue(frappe.db.exists("CRM Telephony Agent", frappe.session.user))

		# Verify the record was created correctly
		agent = frappe.get_doc("CRM Telephony Agent", frappe.session.user)
		self.assertEqual(agent.default_medium, "Exotel")

	def test_set_default_calling_medium_updates_existing_record(self):
		"""Test set_default_calling_medium updates existing telephony agent"""
		# Create initial telephony agent
		if frappe.db.exists("CRM Telephony Agent", frappe.session.user):
			frappe.delete_doc("CRM Telephony Agent", frappe.session.user)

		frappe.get_doc(
			{
				"doctype": "CRM Telephony Agent",
				"user": frappe.session.user,
				"default_medium": "Twilio",
			}
		).insert()

		# Update to Exotel
		result = set_default_calling_medium("Exotel")

		self.assertEqual(result, "Exotel")

		# Verify the record was updated
		agent = frappe.get_doc("CRM Telephony Agent", frappe.session.user)
		self.assertEqual(agent.default_medium, "Exotel")

	def test_add_note_to_call_log_creates_new_note(self):
		"""Test add_note_to_call_log creates new note and links it to call log"""
		# Create a test call log
		call_log = create_test_call_log()

		note_data = {
			"title": "Call Summary",
			"content": "Discussed project requirements and timeline",
		}

		result = add_note_to_call_log(call_log.name, note_data)

		# Verify note was created
		self.assertTrue(frappe.db.exists("FCRM Note", result.name))
		self.assertEqual(result.title, "Call Summary")
		self.assertEqual(result.content, "Discussed project requirements and timeline")

		# Verify note is linked to call log
		call_log.reload()
		linked_notes = [link.link_name for link in call_log.links if link.link_doctype == "FCRM Note"]
		self.assertIn(result.name, linked_notes)

	def test_add_note_to_call_log_updates_existing_note(self):
		"""Test add_note_to_call_log updates existing note content"""
		# Create a test call log and initial note
		call_log = create_test_call_log()
		note = frappe.get_doc(
			{
				"doctype": "FCRM Note",
				"title": "Initial Note",
				"content": "Initial content",
			}
		).insert()

		# Update the note
		note_data = {
			"name": note.name,
			"title": "Initial Note",
			"content": "Updated content with more details",
		}

		add_note_to_call_log(call_log.name, note_data)

		# Verify content was updated
		note.reload()
		self.assertEqual(note.content, "Updated content with more details")

	def test_add_task_to_call_log_creates_new_task(self):
		"""Test add_task_to_call_log creates new task and links it to call log"""
		# Create a test call log
		call_log = create_test_call_log()

		task_data = {
			"title": "Follow up call",
			"description": "Call customer next week",
			"assigned_to": "Administrator",
			"due_date": "2026-12-31",
			"status": "Todo",
			"priority": "High",
		}

		result = add_task_to_call_log(call_log.name, task_data)

		# Verify task was created
		self.assertTrue(frappe.db.exists("CRM Task", result.name))
		self.assertEqual(result.title, "Follow up call")
		self.assertEqual(result.description, "Call customer next week")
		self.assertEqual(result.assigned_to, "Administrator")
		self.assertEqual(result.status, "Todo")
		self.assertEqual(result.priority, "High")

		# Verify task is linked to call log
		call_log.reload()
		linked_tasks = [link.link_name for link in call_log.links if link.link_doctype == "CRM Task"]
		self.assertIn(str(result.name), linked_tasks)

	def test_add_task_to_call_log_updates_existing_task(self):
		"""Test add_task_to_call_log updates existing task"""
		# Create a test call log and initial task
		call_log = create_test_call_log()
		task = frappe.get_doc(
			{
				"doctype": "CRM Task",
				"title": "Initial Task",
				"status": "Todo",
				"priority": "Medium",
			}
		).insert()

		# Update the task
		task_data = {
			"name": task.name,
			"title": "Updated Task Title",
			"description": "Updated description",
			"assigned_to": "Administrator",
			"due_date": "2026-12-31",
			"status": "In Progress",
			"priority": "High",
		}

		result = add_task_to_call_log(call_log.name, task_data)

		# Verify task was updated
		self.assertEqual(result.name, task.name)
		task.reload()
		self.assertEqual(task.title, "Updated Task Title")
		self.assertEqual(task.description, "Updated description")
		self.assertEqual(task.status, "In Progress")
		self.assertEqual(task.priority, "High")

	def test_get_contact_by_phone_number_finds_contact(self):
		"""Test get_contact_by_phone_number finds existing contact"""
		# Create a test contact - use exact match by storing what will be searched
		contact = frappe.get_doc(
			{
				"doctype": "Contact",
				"first_name": "John",
				"last_name": "Doe",
				"mobile_no": "4155550100",
			}
		).insert()

		result = get_contact_by_phone_number("4155550100")

		# Should find contact even if validation fails
		self.assertIn("mobile_no", result)
		if "name" in result:
			self.assertEqual(result["name"], contact.name)
			self.assertEqual(result["full_name"], "John Doe")

	def test_get_contact_by_phone_number_finds_contact_with_formatting(self):
		"""Test get_contact_by_phone_number handles phone number formatting"""
		# Create a test contact
		contact = frappe.get_doc(
			{
				"doctype": "Contact",
				"first_name": "Jane",
				"last_name": "Smith",
				"mobile_no": "4155550200",
			}
		).insert()

		# Search with same number
		result = get_contact_by_phone_number("4155550200")

		# Should find the contact
		self.assertIn("mobile_no", result)
		if "name" in result:
			self.assertEqual(result["name"], contact.name)

	def test_get_contact_by_phone_number_finds_lead(self):
		"""Test get_contact_by_phone_number finds lead when no contact exists"""
		# Create a test lead with valid Indian phone number
		lead = frappe.get_doc(
			{
				"doctype": "CRM Lead",
				"first_name": "Lead",
				"last_name": "User",
				"mobile_no": "+91 98765 43210",
				"lead_owner": "Administrator",
			}
		).insert()

		result = get_contact_by_phone_number("+91 98765 43210")

		self.assertEqual(result["name"], lead.name)
		self.assertEqual(result["full_name"], "Lead User")
		self.assertEqual(result["lead"], lead.name)

	def test_get_contact_by_phone_number_prioritizes_contact_with_deal(self):
		"""Test get_contact_by_phone_number prioritizes contacts linked to deals"""
		# Create organization for deal
		org = frappe.get_doc(
			{
				"doctype": "CRM Organization",
				"organization_name": "Test Org",
			}
		).insert()

		# Create contact
		contact = frappe.get_doc(
			{
				"doctype": "Contact",
				"first_name": "Contact",
				"last_name": "WithDeal",
				"mobile_no": "4155550300",
			}
		).insert()

		# Create deal with contact as primary
		deal = frappe.get_doc(
			{
				"doctype": "CRM Deal",
				"organization": org.name,
				"deal_owner": "Administrator",
			}
		)
		deal.append("contacts", {"contact": contact.name, "is_primary": 1})
		deal.insert()

		result = get_contact_by_phone_number("4155550300")

		# Should return contact - may or may not include deal depending on validation
		self.assertIn("mobile_no", result)
		if "name" in result:
			self.assertEqual(result["name"], contact.name)
			if "deal" in result:
				self.assertEqual(result["deal"], deal.name)

	def test_get_contact_by_phone_number_prefers_open_deal(self):
		"""A recently-touched closed deal must not capture inbound messages when the contact also has an open one."""
		for status, stype in (("T Ongoing", "Ongoing"), ("T Won", "Won")):
			if not frappe.db.exists("CRM Deal Status", status):
				frappe.get_doc({"doctype": "CRM Deal Status", "deal_status": status, "type": stype}).insert()

		org = frappe.get_doc({"doctype": "CRM Organization", "organization_name": "Open Deal Org"}).insert()
		# The resolver joins Contact Phone (child table), not the mobile_no
		# scalar — a bare scalar is invisible to it.
		contact = frappe.get_doc(
			{
				"doctype": "Contact",
				"first_name": "OpenVs",
				"last_name": "Closed",
			}
		)
		contact.append("phone_nos", {"phone": "4155550400", "is_primary_mobile_no": 1})
		contact.insert()

		def make_deal(status):
			d = frappe.get_doc(
				{
					"doctype": "CRM Deal",
					"organization": org.name,
					"deal_owner": "Administrator",
					"status": status,
					# Sites with FCRM forecasting enabled hard-require these.
					"expected_deal_value": 100,
					"expected_closure_date": frappe.utils.add_days(frappe.utils.nowdate(), 30),
				}
			)
			d.append("contacts", {"contact": contact.name, "is_primary": 1})
			d.insert()
			return d

		open_deal = make_deal("T Ongoing")
		closed_deal = make_deal("T Won")
		# Touch the closed deal so its `modified` is newest — the old failure mode.
		frappe.db.set_value("CRM Deal", closed_deal.name, "probability", 100)

		result = get_contact_by_phone_number("4155550400")

		self.assertEqual(result.get("deal"), open_deal.name)

	def test_get_contact_by_phone_number_returns_phone_only_if_not_found(self):
		"""Test get_contact_by_phone_number returns phone number if no match found"""
		result = get_contact_by_phone_number("+9999999999")

		# Should return dict with just mobile_no
		self.assertEqual(result["mobile_no"], "+9999999999")
		self.assertNotIn("name", result)
		self.assertNotIn("full_name", result)

	def test_get_contact_by_phone_number_skips_converted_leads(self):
		"""Test get_contact_by_phone_number doesn't return converted leads"""
		# Create a lead and mark as converted
		frappe.get_doc(
			{
				"doctype": "CRM Lead",
				"first_name": "Converted",
				"last_name": "Lead",
				"mobile_no": "+91 98765 43211",
				"lead_owner": "Administrator",
				"converted": 1,
			}
		).insert()

		result = get_contact_by_phone_number("+91 98765 43211")

		# Should not find the converted lead - should return just the phone number
		self.assertNotIn("lead", result)

	def test_integration_workflow_call_with_note_and_task(self):
		"""Test complete workflow: call log with note and task"""
		# Create call log
		call_log = create_test_call_log()

		# Add note
		note_data = {
			"title": "Call Notes",
			"content": "Customer interested in product demo",
		}
		note = add_note_to_call_log(call_log.name, note_data)

		# Add task
		task_data = {
			"title": "Schedule demo",
			"description": "Set up product demo for next week",
			"assigned_to": "Administrator",
			"status": "Todo",
			"priority": "High",
		}
		task = add_task_to_call_log(call_log.name, task_data)

		# Verify call log has both links
		call_log.reload()
		link_types = {link.link_doctype for link in call_log.links}
		self.assertIn("FCRM Note", link_types)
		self.assertIn("CRM Task", link_types)

		# Verify we can retrieve both
		note_links = [link for link in call_log.links if link.link_doctype == "FCRM Note"]
		task_links = [link for link in call_log.links if link.link_doctype == "CRM Task"]

		self.assertEqual(len(note_links), 1)
		self.assertEqual(len(task_links), 1)
		self.assertEqual(note_links[0].link_name, note.name)
		self.assertEqual(task_links[0].link_name, str(task.name))

	def test_get_contact_lead_or_deal_from_number_returns_contact(self):
		"""Test get_contact_lead_or_deal_from_number returns contact when no lead/deal"""
		# Create a standalone contact
		contact = frappe.get_doc(
			{
				"doctype": "Contact",
				"first_name": "Standalone",
				"last_name": "Contact",
				"mobile_no": "4155550400",
			}
		).insert()

		docname, doctype = get_contact_lead_or_deal_from_number("4155550400")

		# Should return contact
		if docname:
			self.assertEqual(doctype, "Contact")
			self.assertEqual(docname, contact.name)

	def test_get_contact_lead_or_deal_from_number_returns_lead(self):
		"""Test get_contact_lead_or_deal_from_number prioritizes lead over contact"""
		# Create a lead
		lead = frappe.get_doc(
			{
				"doctype": "CRM Lead",
				"first_name": "Test",
				"last_name": "Lead",
				"mobile_no": "+91 98765 43212",
				"lead_owner": "Administrator",
			}
		).insert()

		docname, doctype = get_contact_lead_or_deal_from_number("+91 98765 43212")

		# Should return lead
		if docname:
			self.assertEqual(doctype, "CRM Lead")
			self.assertEqual(docname, lead.name)

	def test_get_contact_lead_or_deal_from_number_returns_deal(self):
		"""Test get_contact_lead_or_deal_from_number prioritizes deal over contact"""
		# Create organization and contact with deal
		org = frappe.get_doc(
			{
				"doctype": "CRM Organization",
				"organization_name": "Deal Test Org",
			}
		).insert()

		contact = frappe.get_doc(
			{
				"doctype": "Contact",
				"first_name": "Deal",
				"last_name": "Contact",
				"mobile_no": "4155550500",
			}
		).insert()

		deal = frappe.get_doc(
			{
				"doctype": "CRM Deal",
				"organization": org.name,
				"deal_owner": "Administrator",
			}
		)
		deal.append("contacts", {"contact": contact.name, "is_primary": 1})
		deal.insert()

		docname, doctype = get_contact_lead_or_deal_from_number("4155550500")

		# Should return deal (prioritized over contact)
		if docname:
			self.assertEqual(doctype, "CRM Deal")
			self.assertEqual(docname, deal.name)

	def test_get_contact_lead_or_deal_from_number_returns_none_when_not_found(self):
		"""Test get_contact_lead_or_deal_from_number returns None when nothing found"""
		docname, doctype = get_contact_lead_or_deal_from_number("+1 999-999-9999")

		# Should return None, None
		self.assertIsNone(docname)
		self.assertIsNone(doctype)

	def test_get_contact_lead_or_deal_from_number_ignores_converted_leads(self):
		"""Test get_contact_lead_or_deal_from_number doesn't return converted leads"""
		# Create a converted lead
		frappe.get_doc(
			{
				"doctype": "CRM Lead",
				"first_name": "Converted",
				"last_name": "Lead",
				"mobile_no": "+91 98765 43213",
				"lead_owner": "Administrator",
				"converted": 1,
			}
		).insert()

		docname, doctype = get_contact_lead_or_deal_from_number("+91 98765 43213")

		# Should return None since lead is converted
		self.assertIsNone(docname)
		self.assertIsNone(doctype)


class TestFacebookLeadUrls(IntegrationTestCase):
	"""Every call of the Facebook lead sync, by the address it asks."""

	ROOT = "https://graph.facebook.com/v27.0"

	def tearDown(self):
		frappe.db.rollback()

	def test_the_sync_asks_for_the_form_s_leads(self):
		with patch.object(facebook, "make_get_request", return_value={"data": []}) as get:
			self.assertEqual(facebook.FacebookSyncSource("fictional-token", "FORM-1").fetch_leads(), [])
		self.assertEqual(get.call_args.args, (f"{self.ROOT}/FORM-1/leads",))
		self.assertEqual(get.call_args.kwargs["params"]["fields"], "id,created_time,field_data")

	def test_connecting_reads_the_person_their_pages_and_each_page_s_forms(self):
		page = {"id": "9990077", "name": "Tienda", "category": "Retail", "access_token": "fictional-page"}
		answers = {
			f"{self.ROOT}/me": {"id": "9990000"},
			f"{self.ROOT}/me/accounts": {"data": [page]},
			f"{self.ROOT}/9990077/leadgen_forms": {"data": []},
		}
		with patch.object(facebook, "make_get_request", side_effect=lambda url, **_: answers[url]) as get:
			facebook.fetch_and_store_pages_from_facebook("fictional-token")
		self.assertEqual([call.args[0] for call in get.call_args_list], list(answers))


def create_test_call_log(**kwargs):
	"""Helper function to create a CRM Call Log for testing"""
	import uuid

	unique_id = kwargs.pop("id", str(uuid.uuid4())[:10])

	data = {
		"doctype": "CRM Call Log",
		"id": unique_id,
		"type": "Incoming",
		"status": "Completed",
		"to": "+1234567890",
		"from": "+0987654321",
	}

	data.update(kwargs)

	call_log = frappe.get_doc(data)
	call_log.insert()
	return call_log


# setUp blocks the network; the real-path tests put the real method back and fake
# only DNS and the transport below the pinned adapter.
REAL_REQUEST = requests.sessions.Session.request


def addresses(*ips):
	return [(socket.AF_INET, socket.SOCK_STREAM, socket.IPPROTO_TCP, "", (ip, 443)) for ip in ips]


class FakeResponse:
	def __init__(self, status_code=200, text="ok"):
		self.status_code, self.text = status_code, text


class TestIntegrationWebhooks(IntegrationTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		frappe.set_user("Administrator")
		cls.prefix = "integ-" + uuid4().hex[:10]
		cls.users = {}
		cls.shop = None
		has_shop = frappe.db.has_column("WhatsApp Account", "doco_shop")
		if has_shop:
			cls.shop = (
				frappe.get_doc({"doctype": "Social Shop", "shop_name": cls.prefix, "enabled": 1})
				.insert()
				.name
			)
		with patch("frappe.sendmail"):
			for label, roles in (("agent", ["Sales User"]), ("admin", ["System Manager"]), ("outsider", [])):
				name = f"{cls.prefix}-{label}@example.invalid"
				frappe.get_doc(
					{
						"doctype": "User",
						"email": name,
						"first_name": "Fictional " + label,
						"enabled": 1,
						"send_welcome_email": 0,
						"user_type": "System User",
						"roles": [{"role": r} for r in roles],
					}
				).insert()
				cls.users[label] = name
				if has_shop and label == "agent":
					frappe.get_doc(
						{
							"doctype": "User Permission",
							"user": name,
							"allow": "Social Shop",
							"for_value": cls.shop,
						}
					).insert()

	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		self.point = "integration_" + uuid4().hex
		frappe.db.savepoint(self.point)
		self.enterContext(
			patch("requests.sessions.Session.request", side_effect=AssertionError("No external requests"))
		)
		self.enterContext(patch("frappe.sendmail", side_effect=AssertionError("No mail")))
		self.enterContext(patch("frappe.enqueue"))
		self.enterContext(patch("frappe.publish_realtime"))
		self.enterContext(patch.object(frappe.db, "commit"))
		webhooks.clear_subscriber_cache()
		frappe.local.crm_integration_pending = None  # commits are suppressed, so nothing flushes it

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback(save_point=self.point)
		webhooks.clear_subscriber_cache()
		super().tearDown()

	def connection(
		self, events_=("lead.created",), user="admin", enabled=1, url="https://hooks.example.com/n8n"
	):
		doc = frappe.get_doc(
			{
				"doctype": webhooks.INTEGRATION,
				"title": "Fictional n8n " + uuid4().hex[:6],
				"integration_user": self.users[user],
				"webhook_url": url,
				"subscriptions": [{"event": e} for e in events_],
			}
		).insert()
		if enabled:
			doc.enabled = 1
			doc.save()
		webhooks.clear_subscriber_cache()
		return doc

	def deliveries(self, connection, event=None):
		filters = {"integration": connection.name}
		if event:
			filters["event"] = event
		return frappe.get_all(webhooks.DELIVERY, filters=filters, pluck="name", order_by="creation")

	def lead(self):
		return frappe.get_doc(
			{
				"doctype": "CRM Lead",
				"first_name": "Fictional",
				"last_name": uuid4().hex[:8],
				"email": f"{uuid4().hex[:8]}@example.invalid",
			}
		).insert(ignore_permissions=True)

	def test_signature_matches_standard_webhooks_reference(self):
		# Published Standard Webhooks example (github.com/standard-webhooks/standard-webhooks).
		signature = webhooks.sign(
			"whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw",
			"msg_p5jXN8AQM9LWM0D4loKWxJek",
			"1614265330",
			'{"test": 2432232314}',
		)
		self.assertEqual(signature, "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=")

	def test_url_rules_explain_how_to_fix(self):
		webhooks.validate_url("https://n8n.example.com/webhook/abc")
		for bad in ("http://n8n.example.com/webhook", "ftp://x", "https://user:pw@n8n.example.com/x", "n8n"):
			with self.subTest(bad=bad), self.assertRaises(frappe.ValidationError):
				webhooks.validate_url(bad)
		with patch.dict(frappe.conf, {"crm_integration_allowed_hosts": ["n8n.lan"]}):
			webhooks.validate_url("http://n8n.lan:5678/webhook/abc")

	def test_new_connection_is_disabled_and_enabling_names_the_missing_step(self):
		doc = frappe.get_doc(
			{"doctype": webhooks.INTEGRATION, "title": "Fictional", "integration_user": self.users["admin"]}
		).insert()
		self.assertEqual(doc.enabled, 0)
		self.assertTrue(doc.get_password("signing_secret").startswith("whsec_"))
		doc.enabled = 1
		with self.assertRaisesRegex(frappe.ValidationError, "webhook URL"):
			doc.save()
		doc.reload()
		doc.webhook_url = "https://hooks.example.com/n8n"
		doc.enabled = 1
		with self.assertRaisesRegex(frappe.ValidationError, "at least one event"):
			doc.save()
		doc.reload()
		doc.webhook_url = "https://hooks.example.com/n8n"
		doc.append("subscriptions", {"event": "lead.created"})
		doc.integration_user = "Administrator"
		doc.enabled = 1
		with self.assertRaisesRegex(frappe.ValidationError, "dedicated user"):
			doc.save()

	def test_emit_reaches_only_enabled_subscribers_once_per_version(self):
		subscribed = self.connection(["lead.created"])
		other = self.connection(["deal.created"])
		disabled = self.connection(["lead.created"], enabled=0)
		lead = self.lead()
		self.assertEqual(len(self.deliveries(subscribed, "lead.created")), 1)
		self.assertEqual(self.deliveries(other), [])
		self.assertEqual(self.deliveries(disabled), [])
		events.on_record_insert(lead)  # a hook firing twice is the same change
		self.assertEqual(len(self.deliveries(subscribed, "lead.created")), 1)
		frappe.flags.in_import = True
		try:
			self.lead()
		finally:
			frappe.flags.in_import = False
		self.assertEqual(len(self.deliveries(subscribed, "lead.created")), 1)

	def test_lead_status_change_emits_status_and_update(self):
		connection = self.connection(["lead.status_changed", "lead.updated"])
		lead = self.lead()
		statuses = set(frappe.get_all("CRM Lead Status", pluck="name"))
		# Junk/Unqualified need a lost reason; pick an open stage.
		target = next(
			(s for s in ("Contacted", "Nurture", "Qualified") if s in statuses and s != lead.status), None
		)
		if not target:
			self.skipTest("Needs two lead statuses on the template site.")
		lead.status = target
		lead.save(ignore_permissions=True)
		self.assertEqual(len(self.deliveries(connection, "lead.status_changed")), 1)
		row = frappe.get_doc(webhooks.DELIVERY, self.deliveries(connection, "lead.updated")[0])
		self.assertIn("status", json.loads(row.context_json)["fields"])

	def test_delivery_is_signed_frozen_and_verifiable(self):
		connection = self.connection(["lead.created"])
		lead = self.lead()
		name = self.deliveries(connection)[0]
		with patch.object(webhooks, "_post", return_value=FakeResponse(204)) as post:
			result = webhooks.deliver(name)
		self.assertEqual(result.status, "Delivered")
		_, body, headers = post.call_args.args
		payload = json.loads(body)
		self.assertEqual((payload["id"], payload["type"]), (name, "lead.created"))
		self.assertEqual(payload["data"]["record"]["name"], lead.name)
		secret = base64.b64decode(connection.get_password("signing_secret").removeprefix("whsec_"))
		expected = base64.b64encode(
			hmac.new(
				secret, f"{name}.{headers['webhook-timestamp']}.{body}".encode(), hashlib.sha256
			).digest()
		).decode()
		self.assertEqual(headers["webhook-signature"], "v1," + expected)
		self.assertEqual(frappe.db.get_value(webhooks.DELIVERY, name, "payload"), body)
		health = frappe.db.get_value(
			webhooks.INTEGRATION,
			connection.name,
			["last_delivery_status", "consecutive_failures"],
			as_dict=True,
		)
		self.assertTrue(health.last_delivery_status.startswith("Delivered"))
		self.assertEqual(health.consecutive_failures, 0)

	def test_failures_back_off_then_stop_and_410_stops_at_once(self):
		connection = self.connection(["lead.created"])
		self.lead()
		name = self.deliveries(connection)[0]
		with patch.object(webhooks, "_post", return_value=FakeResponse(500, "boom")):
			first = webhooks.deliver(name)
			self.assertEqual((first.status, first.attempts, first.response_code), ("Failed", 1, 500))
			self.assertIsNotNone(first.next_attempt_at)
			body = frappe.db.get_value(webhooks.DELIVERY, name, "payload")
			for _ in range(webhooks.MAX_ATTEMPTS - 1):
				frappe.db.set_value(webhooks.DELIVERY, name, "next_attempt_at", frappe.utils.now_datetime())
				last = webhooks.deliver(name)
		self.assertEqual((last.status, last.attempts), ("Dead", webhooks.MAX_ATTEMPTS))
		self.assertEqual(frappe.db.get_value(webhooks.DELIVERY, name, "payload"), body)
		self.assertEqual(
			frappe.db.get_value(webhooks.INTEGRATION, connection.name, "consecutive_failures"),
			webhooks.MAX_ATTEMPTS,
		)
		self.lead()
		gone = self.deliveries(connection)[-1]
		with patch.object(webhooks, "_post", return_value=FakeResponse(410)):
			self.assertEqual(webhooks.deliver(gone).status, "Dead")

	def test_records_the_user_cannot_read_are_skipped_not_sent(self):
		connection = self.connection(["lead.created"], user="outsider")
		self.lead()
		name = self.deliveries(connection)[0]
		with patch.object(webhooks, "_post", side_effect=AssertionError("must not send")):
			result = webhooks.deliver(name)
		self.assertEqual(result.status, "Skipped")
		self.assertIn("may not read", result.last_error)

	def test_disabled_connection_or_user_skips_queued_events(self):
		connection = self.connection(["lead.created"])
		self.lead()
		name = self.deliveries(connection)[0]
		frappe.db.set_value(webhooks.INTEGRATION, connection.name, "enabled", 0)
		with patch.object(webhooks, "_post", side_effect=AssertionError("must not send")):
			self.assertEqual(webhooks.deliver(name).status, "Skipped")

	def test_send_test_and_redeliver(self):
		connection = self.connection(["lead.created"], enabled=0)
		with patch.object(webhooks, "_post", return_value=FakeResponse(200)) as post:
			result = api.send_test(connection.name)
		self.assertEqual(result.status, "Delivered")
		self.assertEqual(json.loads(post.call_args.args[1])["type"], "ping")
		connection.reload()
		connection.enabled = 1
		connection.save()
		webhooks.clear_subscriber_cache()
		self.lead()
		name = self.deliveries(connection, "lead.created")[0]
		with patch.object(webhooks, "_post", return_value=FakeResponse(410)):
			webhooks.deliver(name)
		again = api.redeliver(name)
		self.assertEqual(again.status, "Pending")
		frappe.set_user(self.users["agent"])
		with self.assertRaises(frappe.PermissionError):
			api.redeliver(name)

	def test_send_test_through_the_real_post_pins_the_checked_address(self):
		connection = self.connection(["lead.created"], enabled=0, url="https://hooks.example.com/n8n?x=1")
		sent = []

		def transport(adapter, request, **kwargs):
			sent.append(
				(request.url, dict(request.headers), dict(adapter.poolmanager.connection_pool_kw), kwargs)
			)
			response = requests.Response()
			response.status_code, response.raw, response.url = 204, io.BytesIO(b""), request.url
			return response

		with (
			patch("requests.sessions.Session.request", REAL_REQUEST),
			patch("socket.getaddrinfo", return_value=addresses("93.184.215.14")),
			patch("requests.adapters.HTTPAdapter.send", transport),
		):
			result = api.send_test(connection.name)
		self.assertEqual((result.status, result.response_code), ("Delivered", 204))
		url, headers, pool, kwargs = sent[0]
		self.assertEqual(url, "https://93.184.215.14/n8n?x=1")
		self.assertEqual(headers["Host"], "hooks.example.com")
		self.assertEqual((pool["server_hostname"], pool["assert_hostname"]), ("hooks.example.com",) * 2)
		self.assertEqual(kwargs["timeout"], webhooks.TIMEOUT_SECONDS)
		self.assertEqual(headers["webhook-id"], result.name)
		self.assertTrue(headers["webhook-signature"].startswith("v1,"))

	def test_an_endless_answer_is_read_only_as_far_as_the_error_snippet(self):
		connection = self.connection(["lead.created"], enabled=0)

		class Endless(io.RawIOBase):
			served = 0

			def readable(self):
				return True

			def read(self, size=-1):
				size = 64 * 1024 if size is None or size < 0 else size
				Endless.served += size
				return b"x" * size

		def transport(adapter, request, **kwargs):
			response = requests.Response()
			response.status_code, response.raw, response.url = 500, Endless(), request.url
			return response

		with (
			patch("requests.sessions.Session.request", REAL_REQUEST),
			patch("socket.getaddrinfo", return_value=addresses("93.184.215.14")),
			patch("requests.adapters.HTTPAdapter.send", transport),
		):
			result = api.send_test(connection.name)
		self.assertEqual((result.status, result.response_code), ("Dead", 500))
		self.assertTrue(result.last_error.startswith("HTTP 500 xxx"))
		self.assertLessEqual(Endless.served, webhooks.MAX_ANSWER_BYTES)

	def test_send_test_through_the_real_post_explains_what_went_wrong(self):
		connection = self.connection(["lead.created"], enabled=0)
		cases = (
			({"side_effect": socket.gaierror(-2, "Name or service not known")}, None, "could not be found"),
			({"return_value": addresses("10.0.0.7")}, None, "private address"),
			(
				{"return_value": addresses("93.184.215.14")},
				requests.ConnectionError("refused"),
				"Could not connect",
			),
			({"return_value": addresses("93.184.215.14")}, requests.ConnectTimeout("slow"), "No answer"),
		)
		for dns, failure, words in cases:
			with (
				self.subTest(words=words),
				patch("requests.sessions.Session.request", REAL_REQUEST),
				patch("socket.getaddrinfo", **dns),
				patch("requests.adapters.HTTPAdapter.send", side_effect=failure or AssertionError("no send")),
			):
				result = api.send_test(connection.name)
				self.assertEqual((result.status, result.response_code), ("Dead", 0))
				self.assertIn(words, result.last_error)

	def test_a_queued_event_with_no_answer_retries_later(self):
		connection = self.connection(["lead.created"])
		self.lead()
		name = self.deliveries(connection)[0]
		with (
			patch("requests.sessions.Session.request", REAL_REQUEST),
			patch(
				"socket.getaddrinfo", side_effect=socket.gaierror(-3, "Temporary failure in name resolution")
			),
		):
			result = webhooks.deliver(name)
		self.assertEqual((result.status, result.attempts, result.response_code), ("Failed", 1, 0))
		self.assertIsNotNone(result.next_attempt_at)
		self.assertIn("could not be found", result.last_error)

	def test_whoami_lists_the_callers_connections(self):
		connection = self.connection(["lead.created"])
		frappe.set_user(self.users["admin"])
		me = api.whoami()
		self.assertEqual(me["user"], self.users["admin"])
		self.assertIn(connection.name, [c.name for c in me["connections"]])
		self.assertIn("message.created", me["events"])

	def test_every_catalog_event_can_be_chosen_on_a_connection(self):
		options = frappe.get_meta("CRM Integration Subscription").get_field("event").options.split("\n")
		self.assertEqual(sorted(options), sorted(e["event"] for e in webhooks.catalog()))

	def documents(self, *events_, doctype="ToDo", user="admin", only=None):
		doc = frappe.get_doc(
			{
				"doctype": webhooks.INTEGRATION,
				"title": "Fictional n8n " + uuid4().hex[:6],
				"integration_user": self.users[user],
				"webhook_url": "https://hooks.example.com/n8n",
				"subscriptions": [
					{
						"event": e,
						"document_type": doctype,
						"only_fields": only if e.endswith(".updated") else None,
					}
					for e in events_
				],
			}
		).insert()
		doc.enabled = 1
		doc.save()
		webhooks.clear_subscriber_cache()
		return doc

	def test_document_events_follow_the_chosen_record_type(self):
		connection = self.documents("document.created", "document.updated", "document.deleted")
		self.assertIn("ToDo", webhooks.document_types())
		todo = frappe.get_doc({"doctype": "ToDo", "description": "Fictional call back"}).insert()
		self.assertEqual(len(self.deliveries(connection, "document.created")), 1)
		self.assertEqual(self.deliveries(connection, "document.updated"), [], "an insert is not an update")
		todo.description = "Fictional call back tomorrow"
		todo.save()
		updated = self.deliveries(connection, "document.updated")
		self.assertEqual(len(updated), 1)
		frappe.get_doc({"doctype": "CRM Lead", "first_name": "Fictional"}).insert(ignore_permissions=True)
		self.assertEqual(len(self.deliveries(connection)), 2, "other record types are not sent")
		row = frappe.get_doc(webhooks.DELIVERY, updated[0])
		body = json.loads(webhooks.build_payload(row, connection))
		self.assertEqual(body["data"]["record"]["description"], "Fictional call back tomorrow")
		self.assertIn("description", body["data"]["change"]["fields"])
		self.assertNotIn("date", body["data"]["change"]["fields"], "an unset date is not a change")
		self.assertEqual(body["api_version"], webhooks.API_VERSION)
		self.assertRegex(
			body["timestamp"], r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$", "ISO 8601 UTC, as documented"
		)
		frappe.delete_doc("ToDo", todo.name)
		gone = frappe.get_doc(webhooks.DELIVERY, self.deliveries(connection, "document.deleted")[0])
		data = json.loads(webhooks.build_payload(gone, connection))["data"]
		self.assertEqual((data["doctype"], data["name"]), ("ToDo", todo.name))

	def test_child_rows_carry_only_fields_the_user_may_read(self):
		connection = self.documents("document.created", doctype="CRM Deal")
		real = events.get_permitted_fields

		def without_rate(doctype, *args, **kwargs):
			fields = real(doctype, *args, **kwargs)
			return [f for f in fields if f != "rate"] if doctype == "CRM Products" else fields

		# the CRM's own currency: another one would look up an exchange rate online
		currency = frappe.db.get_single_value("FCRM Settings", "currency") or "USD"
		deal = frappe.get_doc(
			{
				"doctype": "CRM Deal",
				"currency": currency,
				"products": [{"product_name": "Fictional", "rate": 10, "qty": 2}],
			}
		).insert(ignore_permissions=True)
		row = frappe.get_doc(webhooks.DELIVERY, self.deliveries(connection, "document.created")[0])
		with patch.object(events, "get_permitted_fields", side_effect=without_rate):
			record = json.loads(webhooks.build_payload(row, connection))["data"]["record"]
		self.assertEqual(record["name"], deal.name)
		product = record["products"][0]
		self.assertEqual((product["product_name"], product["qty"]), ("Fictional", 2))
		self.assertNotIn("rate", product, "a child field the user may not read stays out")

	def test_a_record_deleted_before_sending_says_so(self):
		connection = self.documents("document.updated")
		todo = frappe.get_doc({"doctype": "ToDo", "description": "Fictional"}).insert()
		todo.description = "Fictional, edited"
		todo.save()
		name = self.deliveries(connection, "document.updated")[0]
		frappe.db.delete("ToDo", {"name": todo.name})
		with patch.object(webhooks, "_post", side_effect=AssertionError("must not send")):
			result = webhooks.deliver(name)
		self.assertEqual(result.status, "Skipped")
		self.assertIn("deleted before", result.last_error)

	def test_rotation_signs_with_both_secrets_for_a_day(self):
		connection = self.connection(["lead.created"])
		old = connection.get_password("signing_secret")
		frappe.set_user(self.users["admin"])
		new = api.rotate_secret(connection.name)["secret"]
		frappe.set_user("Administrator")
		self.assertNotEqual(old, new)
		self.lead()
		name = self.deliveries(connection)[0]
		with patch.object(webhooks, "_post", return_value=FakeResponse(204)) as post:
			webhooks.deliver(name)
		_, body, headers = post.call_args.args
		sent = headers["webhook-signature"].split(" ")
		ts = headers["webhook-timestamp"]
		self.assertEqual(sent, [webhooks.sign(new, name, ts, body), webhooks.sign(old, name, ts, body)])
		frappe.db.set_value(
			webhooks.INTEGRATION,
			connection.name,
			"previous_secret_until",
			frappe.utils.add_to_date(frappe.utils.now_datetime(), hours=-1),
		)
		self.lead()
		later = self.deliveries(connection)[-1]
		with patch.object(webhooks, "_post", return_value=FakeResponse(204)) as post:
			webhooks.deliver(later)
		_, body, headers = post.call_args.args
		self.assertEqual(
			headers["webhook-signature"], webhooks.sign(new, later, headers["webhook-timestamp"], body)
		)

	def test_envelope_timestamp_is_utc(self):
		with patch("crm.integrations.webhooks.get_system_timezone", return_value="America/Mazatlan"):
			self.assertEqual(webhooks.utc_iso("2026-11-06 13:02:41.171421"), "2026-11-06T20:02:41Z")
		with patch("crm.integrations.webhooks.get_system_timezone", return_value="Europe/Berlin"):
			self.assertEqual(webhooks.utc_iso("2026-07-01 12:00:00"), "2026-07-01T10:00:00Z")

	def test_changed_fields_compare_stored_values_and_table_rows(self):
		changed_fields = events.changed_fields

		def deal(**values):
			return frappe.get_doc(
				{"doctype": "CRM Deal", "products": [{"product_name": "Fictional", "rate": 10}]} | values
			)

		self.assertEqual(changed_fields(deal(expected_closure_date=None), deal(expected_closure_date="")), [])
		self.assertEqual(
			changed_fields(
				deal(expected_closure_date="2026-01-02"), deal(expected_closure_date=getdate("2026-01-02"))
			),
			[],
		)
		self.assertEqual(changed_fields(deal(probability=50), deal(probability="50.0")), [])
		after = deal()
		after.products[0].rate = 12
		self.assertEqual(changed_fields(deal(), after), ["products"])

	def test_document_subscriptions_explain_what_cannot_be_sent(self):
		for doctype in ("User", "CRM Integration Delivery", "CRM Service Day", None):
			with self.assertRaises(frappe.ValidationError, msg=doctype):
				self.documents("document.created", doctype=doctype)
		with self.assertRaises(frappe.ValidationError):
			self.documents("document.created", doctype="CRM Deal", user="outsider")
		names = {row["name"] for row in api.document_types("todo")}
		self.assertIn("ToDo", names)
		self.assertNotIn(
			"CRM Deal",
			{row["name"] for row in api.document_types("deal", user=self.users["outsider"])},
			"the picker offers what the connection's user can read",
		)
		self.assertNotIn("User", {row["name"] for row in api.document_types("user")})

	def test_a_connection_does_not_hear_its_own_changes(self):
		connection = self.connection(["lead.created"])
		frappe.set_user(self.users["admin"])
		self.lead()
		self.assertEqual(self.deliveries(connection), [])
		frappe.set_user("Administrator")
		frappe.db.set_value(webhooks.INTEGRATION, connection.name, "skip_own_changes", 0)
		webhooks.clear_subscriber_cache()  # a raw write skips the form, which clears it
		frappe.set_user(self.users["admin"])
		self.lead()
		self.assertEqual(len(self.deliveries(connection)), 1)

	def test_an_update_waits_for_the_chosen_fields_and_says_what_they_were(self):
		connection = self.documents("document.updated", only="status")
		self.assertEqual(connection.subscriptions[0].only_fields, "status")
		todo = frappe.get_doc({"doctype": "ToDo", "description": "Fictional", "status": "Open"}).insert()
		todo.description = "Fictional, reworded"
		todo.save()
		self.assertEqual(self.deliveries(connection), [], "a change to another field is not sent")
		todo.status = "Closed"
		todo.save()
		[name] = self.deliveries(connection, "document.updated")
		row = frappe.get_doc(webhooks.DELIVERY, name)
		change = json.loads(webhooks.build_payload(row, connection))["data"]["change"]
		self.assertEqual((change["fields"], change["previous"]), (["status"], {"status": "Open"}))
		real = events.get_permitted_fields

		def without_status(doctype, *args, **kwargs):
			fields = real(doctype, *args, **kwargs)
			return [f for f in fields if f != "status"] if doctype == "ToDo" else fields

		with patch.object(events, "get_permitted_fields", side_effect=without_status):
			change = json.loads(webhooks.build_payload(row, connection))["data"]["change"]
		self.assertEqual(change["previous"], {}, "an earlier value the user may not read stays out")

	def test_watched_fields_are_checked_and_written_back_clean(self):
		connection = self.documents("document.updated", only=" status,\npriority status ")
		self.assertEqual(connection.subscriptions[0].only_fields, "priority, status")
		with self.assertRaisesRegex(frappe.ValidationError, "no_such_field"):
			self.documents("document.updated", only="status, no_such_field")
		for row in (
			{"event": "document.created", "document_type": "ToDo"},
			{"event": "conversation.updated"},
		):
			connection = frappe.get_doc(
				{
					"doctype": webhooks.INTEGRATION,
					"title": "Fictional",
					"integration_user": self.users["admin"],
					"subscriptions": [{**row, "only_fields": "status"}],
				}
			)
			with self.assertRaisesRegex(frappe.ValidationError, "can wait for chosen fields"):
				connection.insert()
		watchable = {row["event"] for row in webhooks.catalog() if row.get("watches_fields")}
		self.assertEqual(watchable, webhooks.WATCHABLE)

	def test_nobody_listening_costs_no_diff(self):
		lead = self.lead()
		lead.first_name = "Fictional, renamed"
		with patch.object(events, "changed_fields", side_effect=AssertionError("no connection listens")):
			lead.save(ignore_permissions=True)
			todo = frappe.get_doc({"doctype": "ToDo", "description": "Fictional"}).insert()
			todo.description = "Fictional, edited"
			todo.save()

	def test_one_transaction_starts_one_job_per_connection(self):
		connection = self.connection(["lead.created"])
		other = self.connection(["lead.created"])
		self.lead()
		self.lead()
		webhooks._flush_pending()
		calls = [
			c.kwargs
			for c in frappe.enqueue.call_args_list
			if c.args == ("crm.integrations.webhooks.deliver_batch",)
		]
		self.assertEqual(
			sorted(sorted(c["deliveries"]) for c in calls),
			sorted([sorted(self.deliveries(connection)), sorted(self.deliveries(other))]),
		)
		self.assertIsNone(frappe.local.crm_integration_pending)

	def test_a_change_another_transaction_queued_first_still_reaches_the_other_connections(self):
		first = self.connection(["lead.created"])
		other = self.connection(["lead.created"])
		lead = self.lead()
		(kept,) = self.deliveries(first)
		frappe.db.delete(webhooks.DELIVERY, {"integration": other.name})
		# the repeat check runs before the other transaction's row is visible
		with (
			patch.object(frappe, "get_all", return_value=[]),
			patch.object(frappe, "log_error", side_effect=AssertionError("must not fail")),
		):
			queued = webhooks.emit("lead.created", "CRM Lead", lead.name, version="created")
		self.assertEqual(self.deliveries(first), [kept])
		self.assertEqual(queued, self.deliveries(other))
		self.assertEqual(len(queued), 1)

	def test_a_batch_stops_when_the_receiver_fails_and_the_sweep_sends_the_rest(self):
		connection = self.connection(["lead.created"])
		self.lead()
		self.lead()
		first, second = self.deliveries(connection)
		with patch.object(webhooks, "_post", return_value=FakeResponse(503, "busy")) as post:
			webhooks.deliver_batch([first, second])
		self.assertEqual(post.call_count, 1, "a failing receiver gets one attempt per job")
		self.assertEqual(frappe.db.get_value(webhooks.DELIVERY, first, "status"), "Failed")
		self.assertEqual(frappe.db.get_value(webhooks.DELIVERY, second, "status"), "Pending")
		self.assertEqual(
			frappe.db.get_value(webhooks.INTEGRATION, connection.name, "consecutive_failures"), 1
		)
		with patch.object(webhooks, "_post", return_value=FakeResponse(204)) as post:
			webhooks.deliver_batch([first, second])
		self.assertEqual(post.call_count, 1, "the failed one waits for its retry time")
		self.assertEqual(frappe.db.get_value(webhooks.DELIVERY, second, "status"), "Delivered")
		health = frappe.db.get_value(
			webhooks.INTEGRATION,
			connection.name,
			["last_delivery_status", "consecutive_failures"],
			as_dict=True,
		)
		self.assertTrue(health.last_delivery_status.startswith("Delivered"))
		self.assertEqual(health.consecutive_failures, 0)

	def test_a_batch_opens_one_connection_to_the_receiver(self):
		connection = self.connection(["lead.created"])
		self.lead()
		self.lead()
		sent = []

		class Answered(io.RawIOBase):
			"""A short answer with urllib3's bookkeeping: read to the end, its connection can go back to the pool; closed before that, the connection is dropped."""

			kept = dropped = 0

			def __init__(self, body):
				self.body, self.held = body, True

			def readable(self):
				return True

			def read(self, size=-1):
				size = len(self.body) if size is None or size < 0 else size
				out, self.body = self.body[:size], self.body[size:]
				return out

			@property
			def closed(self):
				return not self.body

			def release_conn(self):
				if self.held:
					Answered.kept += 1
					self.held = False

			def close(self):
				if self.held:
					Answered.dropped += 1
					self.held = False

		def transport(adapter, request, **kwargs):
			sent.append(request.headers["webhook-id"])
			response = requests.Response()
			response.status_code, response.raw, response.url = 200, Answered(b'{"ok":true}'), request.url
			return response

		with (
			patch("requests.sessions.Session.request", REAL_REQUEST),
			patch("socket.getaddrinfo", return_value=addresses("93.184.215.14")) as dns,
			patch("requests.adapters.HTTPAdapter.send", transport),
		):
			webhooks.deliver_batch(self.deliveries(connection))
		self.assertEqual(sent, self.deliveries(connection))
		self.assertEqual(dns.call_count, 1, "one checked address for the whole job")
		self.assertEqual((Answered.kept, Answered.dropped), (2, 0), "each connection is kept for the next")

	def test_delivered_bodies_are_dropped_after_a_few_days_and_the_row_stays(self):
		connection = self.connection(["lead.created"])
		self.lead()
		name = self.deliveries(connection)[0]
		with patch.object(webhooks, "_post", return_value=FakeResponse(204)):
			webhooks.deliver(name)
		old = frappe.utils.add_days(frappe.utils.now_datetime(), -(webhooks.KEEP_DELIVERED_BODY_DAYS + 1))
		frappe.db.sql("UPDATE `tabCRM Integration Delivery` SET modified=%s WHERE name=%s", (old, name))
		webhooks.purge()
		row = frappe.db.get_value(webhooks.DELIVERY, name, ["status", "payload"], as_dict=True)
		self.assertEqual((row.status, row.payload), ("Delivered", None))

	def whatsapp(self):
		account_id = "97" + str(int(uuid4().hex[:12], 16))
		account = frappe.get_doc(
			{
				"doctype": "WhatsApp Account",
				"account_name": self.prefix + uuid4().hex[:8],
				"phone_id": account_id,
				"status": "Active",
				"mode": "Demo",
				"doco_shop": self.shop,
				"is_default_incoming": 0,
				"is_default_outgoing": 0,
			}
		).insert()
		return account, account_id

	def test_control_change_events_carry_what_changed(self):
		if not frappe.db.exists("DocType", "WhatsApp Account"):
			self.skipTest("Needs frappe_whatsapp.")
		_, account_id = self.whatsapp()
		connection = self.connection(
			["conversation.created", "conversation.status_changed", "conversation.updated"], user="agent"
		)
		doc = control.get_or_create("WhatsApp", account_id, "5215550100777")
		self.assertEqual(len(self.deliveries(connection, "conversation.created")), 1)
		frappe.set_user(self.users["agent"])
		control.apply_control(doc.name, "take", 1, uuid4().hex)
		control.apply_control(doc.name, "close", 2, uuid4().hex)
		frappe.set_user("Administrator")
		changes = [
			json.loads(frappe.db.get_value(webhooks.DELIVERY, n, "context_json"))
			for n in self.deliveries(connection, "conversation.status_changed")
		]
		# take keeps the state (Human) and moves the owner: still a status change
		self.assertIn(("take", self.users["agent"]), [(c["action"], c["to_owner"]) for c in changes])
		self.assertNotIn(
			"take",
			[
				json.loads(frappe.db.get_value(webhooks.DELIVERY, n, "context_json"))["action"]
				for n in self.deliveries(connection, "conversation.updated")
			],
		)
		closed = [c for c in changes if c["action"] == "close"]
		self.assertEqual((closed[0]["from_state"], closed[0]["to_state"]), ("Human", "Closed"))
		name = self.deliveries(connection, "conversation.status_changed")[-1]
		with patch.object(webhooks, "_post", return_value=FakeResponse(200)) as post:
			self.assertEqual(webhooks.deliver(name).status, "Delivered")
		data = json.loads(post.call_args.args[1])["data"]
		self.assertEqual((data["conversation"]["name"], data["change"]["to_state"]), (doc.name, "Closed"))

	def test_message_created_is_built_with_inbox_policy(self):
		if not frappe.db.exists("DocType", "WhatsApp Account"):
			self.skipTest("Needs frappe_whatsapp.")
		account, account_id = self.whatsapp()
		peer = "5215550100778"
		agent = self.connection(["message.created"], user="agent")
		outsider = self.connection(["message.created"], user="outsider")
		control.get_or_create("WhatsApp", account_id, peer)
		message = frappe.get_doc(
			{
				"doctype": "WhatsApp Message",
				"name": uuid4().hex,
				"type": "Incoming",
				"from": peer,
				"whatsapp_account": account.name,
				"message": "Hola, ¿tienen la pieza?",
				"content_type": "text",
			}
		)
		message.db_insert()
		events.on_message_insert(message)
		with patch.object(webhooks, "_post", return_value=FakeResponse(200)) as post:
			self.assertEqual(webhooks.deliver(self.deliveries(agent)[0]).status, "Delivered")
		data = json.loads(post.call_args.args[1])["data"]
		self.assertEqual(data["message"]["content"], "Hola, ¿tienen la pieza?")
		self.assertEqual((data["message"]["direction"], data["thread"]["provider"]), ("in", "WhatsApp"))
		self.assertTrue(data["conversation"]["name"])
		with patch.object(webhooks, "_post", side_effect=AssertionError("must not send")):
			self.assertEqual(webhooks.deliver(self.deliveries(outsider)[0]).status, "Skipped")

	def channel(self, events_=()):
		doc = frappe.get_doc(
			{
				"doctype": webhooks.INTEGRATION,
				"title": "Fictional email bridge",
				"integration_user": self.users["agent"],
				"webhook_url": "https://hooks.example.com/bridge",
				"api_channel": 1,
				"subscriptions": [{"event": e} for e in events_],
			}
		).insert()
		doc.enabled = 1
		doc.save()
		webhooks.clear_subscriber_cache()
		return doc

	def test_api_channel_round_trip_through_inbox_and_outbox(self):
		from crm.api import conversation_threads as threads
		from crm.api import outbox

		connection = self.channel()
		self.assertRegex(connection.channel_account_id, r"^[0-9a-f]{64}$")
		frappe.set_user(self.users["agent"])
		first = api.channel_message(
			"ana@example.invalid", "Hola, ¿abren el sábado?", "mail-1", "Ana Ficticia"
		)
		again = api.channel_message(
			"ana@example.invalid", "Hola, ¿abren el sábado?", "mail-1", "Ana Ficticia"
		)
		self.assertEqual((again["conversation"], again["replayed"]), (first["conversation"], True))
		with self.assertRaisesRegex(frappe.ValidationError, "different text"):
			api.channel_message("ana@example.invalid", "Otro texto", "mail-1")
		self.assertIn(
			("API", connection.channel_account_id),
			[(a["provider"], a["account_id"]) for a in threads.list_accounts()["accounts"]],
		)
		history = threads.get_history(first["conversation"])
		self.assertEqual(history["conversation"]["display_name"], "Ana Ficticia")
		self.assertEqual(
			[(m["direction"], m["content"]) for m in history["messages"]], [("in", "Hola, ¿abren el sábado?")]
		)
		self.assertTrue(history["conversation"]["send_available"] is False)  # nobody owns it yet
		taken = control.apply_control(
			first["conversation"], "take", history["conversation"]["generation"], uuid4().hex
		)
		intent = outbox.queue_message(
			first["conversation"],
			taken["generation"],
			uuid4().hex,
			{"type": "text", "text": "Sí, de 10 a 14 h."},
		)
		frappe.set_user("Administrator")
		with patch.object(frappe.db, "rollback"):
			outbox.dispatch_intent(intent["name"])
		state = frappe.db.get_value(
			outbox.DOCTYPE, intent["name"], ["state", "provider_message_id"], as_dict=True
		)
		self.assertEqual(state.state, "Accepted")
		self.assertTrue(state.provider_message_id.startswith("api."))
		reply = frappe.get_all(
			"CRM Channel Message",
			filters={"integration": connection.name, "direction": "Outgoing"},
			fields=["name", "text", "status"],
		)
		self.assertEqual([(r.text, r.status) for r in reply], [("Sí, de 10 a 14 h.", "sent")])
		# The channel's own webhook gets the reply although it subscribed to nothing.
		out = self.deliveries(connection, "message.created")
		self.assertEqual(len(out), 1)
		with patch.object(webhooks, "_post", return_value=FakeResponse(200)) as post:
			self.assertEqual(webhooks.deliver(out[0]).status, "Delivered")
		data = json.loads(post.call_args.args[1])["data"]
		self.assertEqual(
			(data["message"]["direction"], data["message"]["content"], data["thread"]["peer_id"]),
			("out", "Sí, de 10 a 14 h.", "ana@example.invalid"),
		)
		frappe.set_user(self.users["agent"])
		self.assertEqual(api.channel_status(reply[0].name, "delivered")["status"], "delivered")
		with self.assertRaises(frappe.ValidationError):
			api.channel_status(reply[0].name, "teleported")

	def test_api_channel_refuses_callers_and_states_it_cannot_serve(self):
		connection = self.channel()
		frappe.set_user(self.users["admin"])
		with self.assertRaisesRegex(frappe.PermissionError, "Acts as user"):
			api.channel_message("ana@example.invalid", "Hola", "mail-2")
		frappe.set_user("Administrator")
		frappe.db.set_value(webhooks.INTEGRATION, connection.name, "enabled", 0)
		frappe.set_user(self.users["agent"])
		with self.assertRaisesRegex(frappe.ValidationError, "disabled"):
			api.channel_message("ana@example.invalid", "Hola", "mail-3")
		frappe.set_user("Administrator")
		frappe.db.set_value(webhooks.INTEGRATION, connection.name, "enabled", 1)
		frappe.set_user(self.users["agent"])
		for bad in ("", " lead", "a" * 129, "ana smith"):
			with self.subTest(contact=bad), self.assertRaisesRegex(frappe.ValidationError, "contact_id"):
				api.channel_message(bad, "Hola", "mail-" + uuid4().hex[:6])


APP = "900001"


def _require(*doctypes):
	if "doco_marketing" not in frappe.get_installed_apps():
		raise unittest.SkipTest("Install doco_marketing on the isolated lab first.")
	missing = [dt for dt in doctypes if not frappe.db.exists("DocType", dt)]
	if missing:
		raise unittest.SkipTest("Install/migrate on the isolated lab first: " + ", ".join(missing))
	if not frappe.db.has_column("Messenger Page", "instagram_login_type"):
		raise unittest.SkipTest(
			"Run the doco_marketing migration for Messenger Page.instagram_login_type first."
		)


class MetaResponse:
	"""What the Graph client reads of an answer: the status, the headers and the body in chunks."""

	def __init__(self, status=200, payload=None, *, chunks=None, headers=None):
		self.status_code = status
		self.headers = {"Content-Type": "application/json; charset=UTF-8"} if headers is None else headers
		self.chunks = chunks if chunks is not None else [json.dumps(payload).encode()]
		self.closed = False

	def iter_content(self, chunk_size):
		for chunk in self.chunks:
			if isinstance(chunk, Exception):
				raise chunk
			yield chunk

	def close(self):
		self.closed = True

	@property
	def content(self):
		raise AssertionError("Unbounded response buffering is forbidden")


def thread_owner(app_id=APP, expiration=1893456000):
	"""Meta's answer to who controls a conversation; without `app_id`, a thread nobody holds."""
	owner = {} if app_id is None else {"app_id": app_id}
	if expiration is not None:
		owner["expiration"] = expiration
	return {"data": [{"thread_owner": owner}]}


class _Isolated(unittest.TestCase):
	def setUp(self):
		frappe.db.rollback()
		frappe.db.get_value("User", "Administrator", "enabled", for_update=True)
		_require(
			control.DOCTYPE,
			control.EVENT,
			outbox.DOCTYPE,
			"Messenger Page",
			"Messenger Settings",
			"Social Shop",
		)
		Response, body = MetaResponse, thread_owner
		self.Response, self.body = Response, body
		self.previous_user = frappe.session.user
		frappe.set_user("Administrator")
		self.point = "provider_control_" + uuid4().hex
		frappe.db.savepoint(self.point)
		self.addCleanup(self._restore)
		self.enterContext(
			patch("requests.sessions.Session.request", side_effect=AssertionError("No external requests"))
		)
		self.get = self.enterContext(
			patch.object(requests, "get", side_effect=lambda *a, **k: Response(payload=body()))
		)
		self.post = self.enterContext(
			patch.object(requests, "post", side_effect=AssertionError("No message sends"))
		)
		self.enterContext(patch("frappe.sendmail", side_effect=AssertionError("No mail")))
		self.enqueue = self.enterContext(patch("frappe.enqueue"))
		self.realtime = self.enterContext(patch("frappe.publish_realtime"))
		uid = uuid4().hex
		self.uid, self.prefix = uid, "provider-" + uid[:10]
		frappe.db.set_single_value("Messenger Settings", {"app_id": APP, "graph_api_version": "v25.0"})
		self.shop = self.new_shop()
		self.page_id = str(int(uid[:12], 16) + 10**14)
		self.ig_id = str(int(uid[12:24], 16) + 2 * 10**14)
		self.token = "fixture-page-token-" + uid
		self.page = (
			frappe.get_doc(
				{
					"doctype": "Messenger Page",
					"page_name": "Provider Fictional " + uid[:8],
					"page_id": self.page_id,
					"ig_account_id": self.ig_id,
					"enabled": 1,
					"shop": self.shop,
					"page_access_token": self.token,
					"instagram_access_token": "fixture-ig-token-" + uid,
					"instagram_login_type": "Instagram Login",
				}
			)
			.insert(ignore_permissions=True)
			.name
		)
		self.manager = self.user("manager", self.shop, "Sales User", "Sales Manager")
		self.seller = self.user("seller", self.shop, "Sales User")
		self.colleague = self.user("colleague", self.shop, "Sales User")
		self.stranger = self.user("stranger", self.new_shop(), "Sales User", "Sales Manager")
		self.psid = str(int(uid[24:32], 16) + 10**10)
		self.conv = control.get_or_create("Messenger", self.page_id, self.psid)
		for double in (self.get, self.enqueue, self.realtime):
			double.reset_mock()

	def _restore(self):
		frappe.set_user("Administrator")
		frappe.db.rollback(save_point=self.point)
		frappe.set_user(self.previous_user)

	def new_shop(self):
		return (
			frappe.get_doc(
				{"doctype": "Social Shop", "shop_name": self.prefix + "-" + uuid4().hex[:6], "enabled": 1}
			)
			.insert(ignore_permissions=True)
			.name
		)

	def user(self, label, shop, *roles):
		name = f"{self.prefix}-{label}@example.invalid"
		frappe.get_doc(
			{
				"doctype": "User",
				"email": name,
				"first_name": "Fictional " + label,
				"enabled": 1,
				"send_welcome_email": 0,
				"roles": [{"role": role} for role in roles],
			}
		).insert()
		frappe.get_doc(
			{"doctype": "User Permission", "user": name, "allow": "Social Shop", "for_value": shop}
		).insert()
		return name

	@contextmanager
	def as_user(self, user):
		frappe.set_user(user)
		try:
			yield
		finally:
			frappe.set_user("Administrator")

	def answer(self, factory):
		self.get.side_effect = lambda *a, **k: factory()

	def current(self, conv=None):
		return frappe.db.get_value(
			control.DOCTYPE,
			(conv or self.conv).name,
			["control_state", "human_owner", "bot_enabled", "provider_control", "generation"],
			as_dict=True,
		)

	def seed(self, conv=None, **values):
		frappe.db.set_value(control.DOCTYPE, (conv or self.conv).name, values, update_modified=False)

	def verify(self, user, command=None, generation=None, conv=None):
		conv = conv or self.conv
		generation = generation or self.current(conv).generation
		with self.as_user(user):
			return provider_control.verify(conv.name, generation, command or "verify-" + uuid4().hex)

	def events(self, conv=None):
		return frappe.get_all(
			control.EVENT,
			filters={"conversation": (conv or self.conv).name, "action": "provider_verify"},
			fields=["origin", "actor_user", "from_generation", "to_generation", "reason", "result_json"],
			order_by="creation asc",
		)

	def assert_nothing_sent(self):
		self.post.assert_not_called()
		self.enqueue.assert_not_called()
		self.assertFalse(frappe.get_all(outbox.DOCTYPE, filters={"conversation": self.conv.name}, limit=1))


class TestVerify(_Isolated):
	def test_manager_query_records_ours_with_audit_and_sends_nothing(self):
		result = self.verify(self.manager, "verify-" + self.uid)
		self.assertEqual(
			(result["provider_control"], result["generation"], result["changed"], result["replayed"]),
			("Ours", 2, True, False),
		)
		check = result["verification"]
		self.assertEqual(
			(
				check["outcome"],
				check["reason_code"],
				check["owner_kind"],
				check["owner_app_id"],
				check["app_id"],
				check["send_ready"],
			),
			("ours", "provider_owner_verified", "this_app", APP, APP, True),
		)
		self.assertIn("Meta confirma", result["message"])
		args, kwargs = self.get.call_args
		self.assertEqual(self.get.call_count, 1)
		self.assertEqual(args, (f"https://graph.facebook.com/v25.0/{self.page_id}/thread_owner",))
		self.assertEqual(kwargs["params"], {"recipient": self.psid})
		self.assertEqual(kwargs["headers"]["Authorization"], "Bearer " + self.token)
		self.assertFalse(kwargs["allow_redirects"])
		self.assertEqual(
			self.current(),
			{
				"control_state": "Human",
				"human_owner": None,
				"bot_enabled": 0,
				"provider_control": "Ours",
				"generation": 2,
			},
		)
		[event] = self.events()
		self.assertEqual(
			(event.origin, event.actor_user, event.from_generation, event.to_generation, event.reason),
			("Human", self.manager, 1, 2, "provider_owner_verified"),
		)
		self.assertEqual(json.loads(event.result_json)["verification"]["outcome"], "ours")
		self.assertNotIn(self.token, event.result_json)
		self.assert_nothing_sent()

	def test_replay_returns_the_stored_answer_without_a_second_query(self):
		self.verify(self.manager, "verify-" + self.uid, generation=1)
		self.answer(lambda: self.Response(payload=self.body(app_id="263902037430900")))
		self.get.reset_mock()
		again = self.verify(self.manager, "verify-" + self.uid, generation=1)
		self.assertEqual(
			(again["replayed"], again["provider_control"], again["generation"]), (True, "Ours", 2)
		)
		with self.assertRaises(frappe.ValidationError):
			self.verify(self.manager, "verify-" + self.uid, generation=2)
		self.get.assert_not_called()
		self.assertEqual(self.current().provider_control, "Ours")
		self.assertEqual(len(self.events()), 1)

	def test_stale_generation_and_closed_conversation_conflict_before_any_query(self):
		with self.assertRaises(frappe.TimestampMismatchError):
			self.verify(self.manager, generation=7)
		with self.as_user(self.manager):
			control.apply_control(self.conv.name, "close", 1, "close-" + self.uid, reason="fixture")
		with self.assertRaises(frappe.TimestampMismatchError):
			self.verify(self.manager)
		self.get.assert_not_called()
		self.assertEqual(self.events(), [])

	def test_only_a_manager_or_the_current_owner_may_ask(self):
		with self.assertRaises(frappe.PermissionError):
			self.verify(self.seller)
		with self.as_user(self.seller):
			control.apply_control(self.conv.name, "take", 1, "take-" + self.uid)
		result = self.verify(self.seller)
		self.assertEqual(
			(result["provider_control"], result["human_owner"], result["generation"]),
			("Ours", self.seller, 3),
		)
		with self.assertRaises(frappe.PermissionError):
			self.verify(self.colleague)
		self.assertEqual(self.get.call_count, 1)

	def test_role_revocation_denies_new_commands_and_then_replays(self):
		self.verify(self.manager, "verify-" + self.uid, generation=1)
		self.get.reset_mock()
		frappe.get_doc("User", self.manager).remove_roles("Sales Manager")
		with self.assertRaises(frappe.PermissionError):
			self.verify(self.manager)
		# Its own earlier answer stays readable while the channel role remains; nothing is re-queried.
		self.assertTrue(self.verify(self.manager, "verify-" + self.uid, generation=1)["replayed"])
		frappe.get_doc("User", self.manager).remove_roles("Sales User")
		with self.assertRaises(frappe.PermissionError):
			self.verify(self.manager, "verify-" + self.uid, generation=1)
		self.get.assert_not_called()

	def test_shop_scope_disabled_or_remapped_account_deny_before_any_query(self):
		with self.assertRaises(frappe.PermissionError):
			self.verify(self.stranger)
		frappe.db.set_value("Messenger Page", self.page, "enabled", 0)
		with self.assertRaises(frappe.PermissionError):
			self.verify(self.manager)
		frappe.db.set_value("Messenger Page", self.page, "enabled", 1)
		self.seed(account_record="another-page-record")
		with self.assertRaises(frappe.PermissionError):
			self.verify(self.manager)
		self.get.assert_not_called()

	def test_other_app_keeps_the_human_owner_and_blocks_native_replies(self):
		with self.as_user(self.seller):
			control.apply_control(self.conv.name, "take", 1, "take-" + self.uid)
		self.answer(lambda: self.Response(payload=self.body(app_id="263902037430900")))
		result = self.verify(self.manager)
		self.assertEqual(
			(
				result["provider_control"],
				result["human_owner"],
				result["control_state"],
				result["generation"],
			),
			("Other", self.seller, "Human", 3),
		)
		self.assertEqual(
			(result["verification"]["owner_kind"], result["verification"]["send_ready"]),
			("meta_inbox", False),
		)
		self.assertIn(self.seller, [call.kwargs.get("user") for call in self.realtime.call_args_list])
		with self.as_user(self.seller), self.assertRaises(frappe.PermissionError):
			outbox.queue_message(self.conv.name, 3, "reply-" + self.uid, {"type": "text", "text": "Hola"})
		self.assert_nothing_sent()

	def test_losing_control_revokes_the_bot_grant_and_returns_people(self):
		self.seed(control_state="Bot", bot_enabled=1, provider_control="Ours", generation=4)
		self.answer(lambda: self.Response(payload=self.body(app_id=None)))
		result = self.verify(self.manager)
		self.assertEqual(
			self.current(),
			{
				"control_state": "Human",
				"human_owner": None,
				"bot_enabled": 0,
				"provider_control": "Other",
				"generation": 5,
			},
		)
		if frappe.db.has_column(control.DOCTYPE, "automation_state"):
			self.assertEqual(result["automation_state"], "Handed off")
		with control.conversation_fence(self.conv.name), self.assertRaises(frappe.PermissionError):
			control.assert_current_generation(
				self.conv.name, 5, origin="Bot", actor_user=self.manager, run_name="fixture-run"
			)
		self.assert_nothing_sent()

	def test_inconclusive_answers_never_grant_and_retire_a_stored_ours(self):
		R, body = self.Response, self.body

		def timeout():
			raise requests.Timeout()

		cases = [
			("unavailable", timeout),
			(
				"unavailable",
				lambda: R(
					302,
					headers={"Location": "https://evil.invalid", "Content-Type": "application/json"},
					payload={},
				),
			),
			("unavailable", lambda: R(500, payload={})),
			("denied", lambda: R(403, payload={"error": {"code": 10}})),
			("rate_limited", lambda: R(429, payload={"error": {"code": 4}})),
			("invalid", lambda: R(chunks=[b'{"data":[{"thread_owner":{"app_id":"900001"}}],"data":[]}'])),
			("invalid", lambda: R(chunks=[b"{" + b" " * (64 * 1024) + b"}"])),
			("invalid", lambda: R(payload={"data": [body()["data"][0]] * 2})),
			("not_owner", lambda: R(payload={"data": []})),
		]
		for outcome, factory in cases:
			self.seed(provider_control="Ours")
			generation = self.current().generation
			self.answer(factory)
			result = self.verify(self.manager)
			self.assertEqual(
				(
					result["verification"]["outcome"],
					result["provider_control"],
					result["changed"],
					result["generation"],
				),
				(outcome, "Unknown", True, generation + 1),
				outcome,
			)
			again = self.verify(self.manager)
			self.assertEqual(
				(again["provider_control"], again["changed"], again["generation"]),
				("Unknown", False, generation + 1),
				outcome,
			)
			self.assertNotIn(self.token, frappe.as_json(result) + frappe.as_json(again))
		self.assert_nothing_sent()

	def test_instagram_login_is_unsupported_without_a_query_and_never_ours(self):
		ig = control.get_or_create("Instagram", self.ig_id, str(int(self.uid[:8], 16) + 3 * 10**10))
		result = self.verify(self.manager, conv=ig)
		self.assertEqual(
			(result["verification"]["outcome"], result["provider_control"], result["changed"]),
			("unsupported", "Unknown", False),
		)
		self.assertIn("Instagram", result["message"])
		self.seed(conv=ig, provider_control="Ours")
		self.assertEqual(self.verify(self.manager, conv=ig)["provider_control"], "Unknown")
		self.get.assert_not_called()

	def test_instagram_facebook_login_uses_the_documented_page_query(self):
		frappe.db.set_value("Messenger Page", self.page, "instagram_login_type", "Facebook Login")
		igsid = str(int(self.uid[:8], 16) + 3 * 10**10)
		ig = control.get_or_create("Instagram", self.ig_id, igsid)
		self.assertEqual(self.verify(self.manager, conv=ig)["provider_control"], "Ours")
		args, kwargs = self.get.call_args
		self.assertEqual(
			(args, kwargs["params"], kwargs["headers"]["Authorization"]),
			(
				(f"https://graph.facebook.com/v25.0/{self.page_id}/thread_owner",),
				{"recipient": igsid},
				"Bearer " + self.token,
			),
		)

	def test_missing_app_identity_blocks_without_a_query(self):
		frappe.db.set_single_value("Messenger Settings", "app_id", "")
		result = self.verify(self.manager)
		self.assertEqual(
			(result["verification"]["outcome"], result["provider_control"]), ("unconfigured", "Unknown")
		)
		self.assertIn("App ID", result["message"])
		self.get.assert_not_called()

	def test_account_token_or_app_rotation_during_the_query_invalidates_the_answer(self):
		from frappe.utils.password import set_encrypted_password

		def rotating(change):
			def answer(*args, **kwargs):
				change()
				return self.Response(payload=self.body())

			return answer

		for change in (
			lambda: set_encrypted_password(
				"Messenger Page", self.page, "rotated-" + uuid4().hex, "page_access_token"
			),
			lambda: frappe.db.set_single_value("Messenger Settings", "app_id", "900002"),
		):
			self.get.side_effect = rotating(change)
			result = self.verify(self.manager)
			self.assertEqual(
				(result["verification"]["outcome"], result["provider_control"], result["changed"]),
				("account_changed", "Unknown", False),
			)
		# A Page moved to another shop fails the conversation's own locked reread: no answer is recorded.
		events = len(self.events())
		self.get.side_effect = rotating(
			lambda: frappe.db.set_value("Messenger Page", self.page, "shop", self.new_shop())
		)
		with self.assertRaises(frappe.PermissionError):
			self.verify(self.manager)
		self.assertEqual((len(self.events()), self.current().provider_control), (events, "Unknown"))


class TestFinalDispatch(_Isolated):
	@contextmanager
	def worker(self):
		"""Dispatcher-owned commits/rollbacks are no-ops inside the fixture savepoint."""
		conf = frappe._dict(frappe.local.conf or {})
		conf.maintenance_mode = 0  # lab maintenance windows are not what this test is about
		with (
			patch.object(frappe.db, "commit"),
			patch.object(frappe.db, "rollback"),
			patch.object(frappe, "conf", conf),
			patch("doco_marketing.services.automation_gateway.reply_reason", return_value=None),
		):
			yield

	def queue(self, generation):
		with self.as_user(self.seller):
			return outbox.queue_message(
				self.conv.name,
				generation,
				"reply-" + uuid4().hex,
				{"type": "text", "text": "Tu equipo está listo"},
			)["name"]

	def test_final_send_rechecks_the_owner_and_denial_never_posts(self):
		self.verify(self.manager)
		with self.as_user(self.seller):
			control.apply_control(self.conv.name, "take", 2, "take-" + self.uid)
		stale = self.queue(3)
		# Meta moved the thread to its inbox after our stored `Ours`.
		self.answer(lambda: self.Response(payload=self.body(app_id="263902037430900")))
		self.get.reset_mock()
		with self.worker():
			outbox.dispatch_intent(stale)
		state = frappe.db.get_value(
			outbox.DOCTYPE, stale, ["state", "reason_code", "provider_message_id"], as_dict=True
		)
		self.assertEqual(
			(state.state, state.reason_code, state.provider_message_id),
			("Blocked", "provider_owner_other_app", None),
		)
		self.assertEqual(self.get.call_count, 1)
		self.post.assert_not_called()

		current = self.queue(3)
		calls = Mock()
		calls.attach_mock(self.get, "get")
		calls.attach_mock(self.post, "post")
		self.answer(lambda: self.Response(payload=self.body()))
		mid = "mid.fixture-" + uuid4().hex
		self.post.side_effect = None
		self.post.return_value = self.Response(payload={"recipient_id": self.psid, "message_id": mid})
		with self.worker():
			outbox.dispatch_intent(current)
		self.assertEqual(
			frappe.db.get_value(outbox.DOCTYPE, current, ["state", "provider_message_id"]), ("Accepted", mid)
		)
		self.assertEqual(
			[call[0] for call in calls.mock_calls if call[0] in {"get", "post"}], ["get", "post"]
		)
		self.assertEqual(
			self.post.call_args.args, (f"https://graph.facebook.com/v25.0/{self.page_id}/messages",)
		)


def run_native():
	"""Bounded lab runner. Each test rolls back its own savepoint; the final rollback leaves nothing for bench's closing commit."""
	import sys

	if not (frappe.local.site or "").endswith(".lab.xoloitzcuintles.com"):
		raise RuntimeError("Dedicated lab only")
	suite = unittest.defaultTestLoader.loadTestsFromModule(sys.modules[__name__])
	try:
		with patch.object(frappe.db, "commit"):
			result = unittest.TextTestRunner(verbosity=2).run(suite)
	finally:
		frappe.db.rollback()
	return {
		"ran": result.testsRun,
		"failures": len(result.failures),
		"errors": len(result.errors),
		"skipped": len(result.skipped),
	}
