"""CRM's manual (wa.me) WhatsApp path, from fictional records; nothing is sent.

The site's channel (mode, digits, link) belongs to ``frappe_whatsapp.channel``;
these tests stand in for it so CRM's own rules are checked on any site.

Deal/Lead chat numbers from fictional records; nothing is sent.

Native two-account privacy: controllers, real permissions, no authority mocks.

Only transport/enqueue are doubled. Callback drains exercise registered dispatch
without committing this rollback-isolated fixture; a real commit/probe is separate.

Native connector role lifecycle; fixture writes roll back, authority is real.

Attribution ladder (crm.api.whatsapp_routing): open deal wins; terminal
deals only inside their post-sale window (RO warranty or grace); beyond that
the message stays an orphan instead of resurrecting a dead deal.

Native template policy with real template rows and no provider transport.
"""

import json
import random
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from urllib.parse import quote
from uuid import uuid4

import frappe
from frappe.desk.form.assign_to import add as assign
from frappe.model import get_permitted_fields
from frappe.permissions import has_permission, has_user_permission, update_permission_property
from frappe.tests import IntegrationTestCase
from frappe.utils import CallbackManager, add_days, add_to_date, now_datetime

from crm.api import outbox_policy as policy
from crm.api import whatsapp, whatsapp_contacts
from crm.api import whatsapp_channel as crm_channel
from crm.api import whatsapp_contacts as contacts
from crm.api.notifications import get_notifications
from crm.api.whatsapp import (
	add_roles,
	after_app_install,
	get_whatsapp_messages,
	notify_agent,
	on_update,
	validate,
)
from crm.api.whatsapp_routing import (
	POST_SALE_GRACE_DAYS,
	resolve_inbound_reference,
	resolve_reference_for_number,
)
from crm.fcrm.doctype.crm_notification.crm_notification import notify_user, publish_notification
from crm.permissions import whatsapp_read as scope
from crm.tests.test_offers import OfferFixture


# Plain unittest.TestCase: FrappeTestCase's test-record loader pulls ERPNext
# fixtures that don't build on the doco sites (see TestWhatsAppRouting).
class TestWhatsAppHooks(unittest.TestCase):
	def tearDown(self):
		frappe.db.rollback()

	# --- validate() ---

	@staticmethod
	def _doc(phone="+15551234567", ref_dt=None, ref_dn=None, direction="Incoming"):
		"""MagicMock whose .get() answers per-key — validate() now reads reference_doctype/reference_name via .get() before the phone."""
		doc = MagicMock()
		doc.type = direction
		values = {
			"type": direction,
			"from": phone,
			"to": phone,
			"reference_doctype": ref_dt,
			"reference_name": ref_dn,
		}
		doc.get.side_effect = lambda k, *a: values.get(k)
		doc.reference_doctype = ref_dt
		doc.reference_name = ref_dn
		return doc

	def test_validate_sets_reference_from_verified_receipt(self):
		"""Only the validated receipt/conversation seam may attribute an incoming row."""
		doc = self._doc()
		with patch(
			"crm.api.whatsapp_routing.verified_receipt_reference",
			return_value=("LEAD-0001", "CRM Lead"),
		):
			validate(doc, None)

		self.assertEqual(doc.reference_doctype, "CRM Lead")
		self.assertEqual(doc.reference_name, "LEAD-0001")

	def test_validate_attaches_unverified_inbound_through_ladder(self):
		"""Without a verified receipt, an inbound still auto-attaches via the ladder."""
		doc = self._doc()
		with (
			patch("crm.api.whatsapp_routing.verified_receipt_reference", return_value=(None, None)),
			patch(
				"crm.api.whatsapp_routing.resolve_inbound_reference",
				return_value=("CRM-DEAL-OPEN", "CRM Deal"),
			) as ladder,
		):
			validate(doc, None)

		ladder.assert_called_once_with("+15551234567")
		self.assertEqual((doc.reference_doctype, doc.reference_name), ("CRM Deal", "CRM-DEAL-OPEN"))

	def test_validate_prefers_verified_receipt_over_ladder(self):
		doc = self._doc()
		with (
			patch(
				"crm.api.whatsapp_routing.verified_receipt_reference",
				return_value=("LEAD-0001", "CRM Lead"),
			),
			patch("crm.api.whatsapp_routing.resolve_inbound_reference") as ladder,
		):
			validate(doc, None)

		ladder.assert_not_called()
		self.assertEqual(doc.reference_name, "LEAD-0001")

	def test_validate_skips_reference_when_no_contact_found(self):
		"""validate() leaves reference fields untouched when number is unknown"""
		doc = self._doc(phone="+15559999999")
		with (
			patch("crm.api.whatsapp_routing.verified_receipt_reference", return_value=(None, None)),
			patch("crm.api.whatsapp_routing.resolve_inbound_reference", return_value=(None, None)),
		):
			validate(doc, None)

		self.assertIsNone(doc.reference_doctype)
		self.assertIsNone(doc.reference_name)

	def test_validate_respects_preset_reference(self):
		"""An explicitly-threaded message (inbox composer, taller review queue) must NOT be re-routed by the resolver."""
		doc = self._doc(ref_dt="CRM Deal", ref_dn="CRM-DEAL-PRESET")
		with (
			patch(
				"crm.api.whatsapp_routing.resolve_reference_for_number",
				return_value=("CRM-DEAL-OTHER", "CRM Deal"),
			) as mock_resolve,
			patch("frappe.get_doc") as load,
		):
			validate(doc, None)
			load.assert_called_once_with("CRM Deal", "CRM-DEAL-PRESET")
			load.return_value.check_permission.assert_called_once_with("read")

		mock_resolve.assert_not_called()
		self.assertEqual(doc.reference_name, "CRM-DEAL-PRESET")

	def test_validate_logs_error_on_exception(self):
		"""validate() catches lookup exceptions and logs them instead of raising"""
		doc = self._doc(phone="invalid-number", direction="Outgoing")
		with (
			patch(
				"crm.api.whatsapp_routing.resolve_reference_for_number",
				side_effect=Exception("parse error"),
			),
			patch("frappe.log_error") as mock_log,
		):
			validate(doc, None)  # must not raise

		mock_log.assert_called_once()

	# --- notify_agent() ---

	def test_notify_agent_returns_early_when_no_reference(self):
		"""notify_agent() skips notification when reference_doctype and reference_name are absent"""
		doc = MagicMock()
		doc.type = "Incoming"
		doc.reference_doctype = None
		doc.reference_name = None

		with patch("crm.api.whatsapp.get_assigned_users") as mock_users:
			notify_agent(doc)  # must not raise

		mock_users.assert_not_called()

	def test_notify_agent_returns_early_when_reference_doctype_missing(self):
		"""notify_agent() skips notification when only reference_doctype is absent"""
		doc = MagicMock()
		doc.type = "Incoming"
		doc.reference_doctype = ""
		doc.reference_name = "LEAD-0001"

		with patch("crm.api.whatsapp.get_assigned_users") as mock_users:
			notify_agent(doc)

		mock_users.assert_not_called()


def _fake_digits(raw, region=None):
	# Stand-in for frappe_whatsapp.channel.wa_digits: the region completes a
	# 10-digit national number, anything shorter is not diallable.
	digits = "".join(c for c in str(raw or "") if c.isdigit())
	return f"52{digits[-10:]}" if region == "MX" and len(digits) >= 10 else None


def _fake_channel(mode="manual", shop="", hint=None):
	return SimpleNamespace(
		resolve_mode=lambda: mode,
		site_region=lambda: "MX",
		wa_digits=_fake_digits,
		wa_link=lambda d, text=None: f"https://wa.me/{d}" + (f"?text={quote(text, safe='')}" if text else ""),
		shop_number=lambda: shop,
		sender_hint=lambda: hint,
	)


class TestWithoutChannelModule(unittest.TestCase):
	def test_missing_frappe_whatsapp_channel_means_off(self):
		with patch.object(crm_channel, "channel", None):
			self.assertEqual(crm_channel.resolve_mode(), "off")
			with self.assertRaises(frappe.ValidationError):
				crm_channel._require_manual()


class TestManualChannel(unittest.TestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		self.point = "wa_channel_" + uuid4().hex
		frappe.db.savepoint(self.point)
		self.channel = _fake_channel(shop="+52 55 0000 0000", hint="Envía desde el WhatsApp del negocio.")
		self.enterContext(patch.object(crm_channel, "channel", self.channel))

	def tearDown(self):
		frappe.db.rollback(save_point=self.point)

	def lead(self, **values):
		name = uuid4().hex
		# new_doc applies field defaults (a site's `mobile_is_whatsapp` defaults to 1).
		doc = frappe.new_doc("CRM Lead")
		doc.update({"name": name, "first_name": "Fictional", "lead_name": "Fictional Uno", **values})
		doc.db_insert()
		return name

	def template(self, body, field_names="", status="APPROVED", sample_values=""):
		if not frappe.db.exists("DocType", "WhatsApp Templates"):
			self.skipTest("frappe_whatsapp not installed")
		name = "wa-channel-" + uuid4().hex[:10]
		frappe.get_doc(
			{
				"doctype": "WhatsApp Templates",
				"name": name,
				"template_name": name,
				"actual_name": name,
				"template": body,
				"field_names": field_names,
				"sample_values": sample_values,
				"status": status,
				"for_doctype": "CRM Lead",
			}
		).db_insert()
		return name

	def test_recipient_is_the_mobile(self):
		lead = self.lead(mobile_no="55 1234 5678", phone="33 1234 5678")
		self.assertEqual(crm_channel.recipient("CRM Lead", lead), "525512345678")

	def test_recipient_skips_a_mobile_marked_not_whatsapp(self):
		lead = self.lead(mobile_no="55 1234 5678", phone="33 1234 5678")
		doc = frappe.get_doc("CRM Lead", lead)
		doc.mobile_is_whatsapp = 0
		with (
			patch.object(crm_channel.frappe, "get_doc", return_value=doc),
			patch.object(type(doc.meta), "has_field", lambda meta, f: True),
		):
			self.assertEqual(crm_channel.recipient("CRM Lead", lead), "523312345678")

	def test_recipient_falls_through_undiallable_numbers(self):
		lead = self.lead(mobile_no="12345", phone="33 1234 5678")
		self.assertEqual(crm_channel.recipient("CRM Lead", lead), "523312345678")

	def test_recipient_refuses_a_number_the_record_does_not_hold(self):
		lead = self.lead(mobile_no="55 1234 5678")
		self.assertEqual(crm_channel.recipient("CRM Lead", lead, "5215512345678"), "525512345678")
		with self.assertRaises(frappe.PermissionError):
			crm_channel.recipient("CRM Lead", lead, "5599998888")

	def test_template_is_filled_into_the_wa_me_link(self):
		lead = self.lead(mobile_no="55 1234 5678")
		tpl = self.template("Hola {{1}}, gracias por escribir.", field_names="lead_name")
		out = crm_channel.prepare_manual_message("CRM Lead", lead, template=tpl)
		self.assertEqual(out["text"], "Hola Fictional Uno, gracias por escribir.")
		self.assertEqual(out["url"], "https://wa.me/525512345678?text=" + quote(out["text"], safe=""))
		self.assertEqual(out["missing"], [])

	def test_empty_record_field_is_reported_missing(self):
		lead = self.lead(mobile_no="55 1234 5678")
		tpl = self.template("Hola {{1}}, tu correo es {{2}}.", field_names="lead_name,email")
		out = crm_channel.prepare_manual_message("CRM Lead", lead, template=tpl)
		self.assertEqual(out["missing"], [frappe._(frappe.get_meta("CRM Lead").get_field("email").label)])

	def test_sample_values_never_reach_a_customer(self):
		"""No field mapping: frappe_whatsapp would send Meta's samples."""
		lead = self.lead(mobile_no="55 1234 5678")
		tpl = self.template("Hola {{1}}, tu pedido {{2}}.", sample_values="Marco,abc123")
		out = crm_channel.prepare_manual_message("CRM Lead", lead, template=tpl)
		self.assertEqual(out["text"], "Hola {{1}}, tu pedido {{2}}.")
		self.assertNotIn("Marco", out["text"])
		self.assertEqual(len(out["missing"]), 2)

	def test_unmapped_placeholder_is_reported(self):
		lead = self.lead(mobile_no="55 1234 5678")
		tpl = self.template("Hola {{1}}, ver {{2}}.", field_names="lead_name")
		out = crm_channel.prepare_manual_message("CRM Lead", lead, template=tpl)
		self.assertEqual(out["text"], "Hola Fictional Uno, ver {{2}}.")
		self.assertEqual(len(out["missing"]), 1)

	def test_composer_preview_and_manual_link_carry_the_same_values(self):
		"""The composer (API send) and the manual box resolve through one contract."""
		from crm.api.whatsapp import template_vars

		if template_vars is None:
			self.skipTest("frappe_whatsapp without the template contract")
		from crm.api.whatsapp import get_template_preview

		lead = self.lead(mobile_no="55 1234 5678")
		tpl = self.template("Hola {{1}} ({{2}}).", field_names="customer_first_name,customer_name")
		preview = get_template_preview("CRM Lead", lead, tpl)
		self.assertEqual([v["value"] for v in preview["variables"]], ["Fictional", "Fictional Uno"])
		out = crm_channel.prepare_manual_message("CRM Lead", lead, template=tpl)
		self.assertEqual(out["text"], preview["rendered"])
		self.assertEqual(out["text"], "Hola Fictional (Fictional Uno).")

	def test_composer_preview_never_prefills_meta_samples(self):
		from crm.api.whatsapp import get_template_preview

		lead = self.lead(mobile_no="55 1234 5678")
		tpl = self.template("Orden {{1}} lista.", sample_values="REP-2026-0001")
		preview = get_template_preview("CRM Lead", lead, tpl)
		self.assertEqual(preview["variables"][0]["value"], "")
		self.assertEqual(len(preview["missing"]), 1)
		self.assertNotIn("REP-2026-0001", preview["rendered"])

	def test_composer_send_is_refused_while_a_variable_is_empty(self):
		"""Checked in CRM itself, so it holds on any frappe_whatsapp version."""
		from crm.api.whatsapp import _require_every_variable

		tpl = self.template("Orden {{1}}, folio {{2}}.", sample_values="Juan,REP-2026-0001")
		with self.assertRaises(frappe.ValidationError):
			_require_every_variable(tpl, json.dumps({"1": "Ana", "2": " "}))
		with self.assertRaises(frappe.ValidationError):
			_require_every_variable(tpl, None)
		_require_every_variable(tpl, json.dumps({"1": "Ana", "2": "RO-1"}))
		_require_every_variable(self.template("Sin variables."), None)

	def test_unapproved_template_is_not_offered(self):
		lead = self.lead(mobile_no="55 1234 5678")
		tpl = self.template("Borrador {{1}}", field_names="lead_name", status="REJECTED")
		self.assertNotIn(tpl, [t["name"] for t in crm_channel.list_manual_templates("CRM Lead")])
		with self.assertRaises(frappe.ValidationError):
			crm_channel.prepare_manual_message("CRM Lead", lead, template=tpl)

	def test_free_text_link_and_bare_link(self):
		lead = self.lead(mobile_no="55 1234 5678")
		out = crm_channel.prepare_manual_message("CRM Lead", lead, text="¿Sigue en pie la cita?")
		self.assertEqual(out["url"], "https://wa.me/525512345678?text=%C2%BFSigue%20en%20pie%20la%20cita%3F")
		info = crm_channel.get_record_channel("CRM Lead", lead)
		self.assertEqual(info["url"], "https://wa.me/525512345678")
		self.assertEqual(info["shop_number"], "+52 55 0000 0000")
		self.assertEqual(info["sender_hint"], "Envía desde el WhatsApp del negocio.")

	def test_log_says_opened_not_delivered(self):
		lead = self.lead(mobile_no="55 1234 5678")
		has_messages = frappe.db.exists("DocType", "WhatsApp Message")
		messages = frappe.db.count("WhatsApp Message") if has_messages else 0
		name = crm_channel.log_manual_open("CRM Lead", lead, text="Hola <b>Uno</b>")
		comment = frappe.get_doc("Comment", name)
		self.assertEqual((comment.reference_doctype, comment.reference_name), ("CRM Lead", lead))
		self.assertEqual(comment.comment_type, "Comment")
		self.assertIn("manualmente", comment.content)
		self.assertIn("no confirmado", comment.content)
		self.assertIn("&lt;b&gt;Uno", comment.content)
		if has_messages:
			self.assertEqual(frappe.db.count("WhatsApp Message"), messages)

	def test_api_and_off_never_produce_a_wa_me_link(self):
		lead = self.lead(mobile_no="55 1234 5678")
		for mode in ("api", "off"):
			with patch.object(crm_channel, "channel", _fake_channel(mode=mode, shop="+52 55 0000 0000")):
				info = crm_channel.get_record_channel("CRM Lead", lead)
				self.assertEqual(info["mode"], mode)
				self.assertIsNone(info["url"])
				self.assertEqual(info["shop_number"], "")
				with self.assertRaises(frappe.ValidationError):
					crm_channel.prepare_manual_message("CRM Lead", lead, text="Hola")
				with self.assertRaises(frappe.ValidationError):
					crm_channel.log_manual_open("CRM Lead", lead, text="Hola")


class TestRealChannelDigits(unittest.TestCase):
	"""Once frappe_whatsapp ships `channel`, CRM relies on its digits rule."""

	def setUp(self):
		if crm_channel.channel is None:
			self.skipTest("frappe_whatsapp.channel not installed")

	def test_region_completion_and_legacy_mobile_fold(self):
		wa_digits = crm_channel.channel.wa_digits
		self.assertEqual(wa_digits("55 1234 5678", "MX"), "525512345678")
		self.assertEqual(wa_digits("+52 1 55 1234 5678", "MX"), "525512345678")
		self.assertEqual(wa_digits("5215512345678", "MX"), "525512345678")
		self.assertIsNone(wa_digits("12345", "MX"))


class TestRecordWhatsapp(unittest.TestCase):
	"""What a record's WhatsApp icon opens, per mode; nothing is sent or opened here."""

	def setUp(self):
		self.doc = frappe._dict(doctype="Delivery Note", name="DN-FICT-1", customer="CUST-FICT")
		self.readable = True
		for p in (
			patch.object(frappe.db, "exists", return_value=True),
			patch.object(frappe, "get_doc", side_effect=lambda *a, **k: self.doc),
			patch.object(frappe, "has_permission", side_effect=lambda *a, **k: self.readable),
			patch.object(crm_channel, "channel", _fake_channel(mode="api")),
			patch.object(crm_channel, "_document_send_type", side_effect=lambda dt: dt == "Sales Invoice"),
			patch.object(crm_channel, "_customer_thread", return_value=None),
			patch.object(crm_channel, "_customer_conversation", return_value=None),
		):
			self.enterContext(p)

	def ask(self, phone="+52 669 123 4567"):
		return crm_channel.record_whatsapp(self.doc.doctype, self.doc.name, phone)

	def test_manual_mode_keeps_the_composer_and_off_gives_a_reason(self):
		with patch.object(crm_channel, "channel", _fake_channel(mode="manual")):
			self.assertEqual(self.ask(), {"action": "composer"})
		with patch.object(crm_channel, "channel", _fake_channel(mode="off")):
			self.assertEqual(self.ask()["action"], "none")

	def test_an_official_account_sends_a_document_doco_handles(self):
		self.doc = frappe._dict(self.doc, doctype="Sales Invoice", name="SINV-FICT-1")
		self.assertEqual(self.ask(), {"action": "send"})

	def test_other_records_open_the_customers_thread_then_conversation_then_a_reason(self):
		with patch.object(crm_channel, "_customer_thread", return_value=("CRM Deal", "DEAL-FICT")) as thread:
			self.assertEqual(self.ask(), {"action": "thread", "doctype": "CRM Deal", "name": "DEAL-FICT"})
		thread.assert_called_once_with("CUST-FICT", "526691234567")
		with patch.object(crm_channel, "_customer_conversation", return_value="conv-fict"):
			self.assertEqual(self.ask(), {"action": "conversation", "name": "conv-fict"})
		self.assertEqual(self.ask()["action"], "none")

	def test_a_frappe_whatsapp_without_the_channel_module_follows_the_api_flag(self):
		self.doc = frappe._dict(self.doc, doctype="Sales Invoice", name="SINV-FICT-1")
		with (
			patch.object(crm_channel, "channel", None),
			patch("crm.api.whatsapp.is_whatsapp_enabled", return_value=True),
		):
			self.assertEqual(self.ask(), {"action": "send"})

	def test_an_unreadable_record_is_refused(self):
		self.readable = False
		with self.assertRaises(frappe.PermissionError):
			self.ask()

	def test_the_customer_of_each_kind_of_record(self):
		cases = (
			(frappe._dict(doctype="Customer", name="CUST-A"), "CUST-A"),
			(
				frappe._dict(
					doctype="Contact",
					links=[
						frappe._dict(link_doctype="Supplier", link_name="SUP-1"),
						frappe._dict(link_doctype="Customer", link_name="CUST-E"),
					],
				),
				"CUST-E",
			),
			(frappe._dict(doctype="Quotation", quotation_to="Customer", party_name="CUST-B"), "CUST-B"),
			(frappe._dict(doctype="Quotation", quotation_to="Lead", party_name="LEAD-1"), None),
			(frappe._dict(doctype="Payment Entry", party_type="Customer", party="CUST-C"), "CUST-C"),
			(frappe._dict(doctype="Sales Order", customer="CUST-D"), "CUST-D"),
		)
		for doc, customer in cases:
			with self.subTest(doc.doctype):
				self.assertEqual(crm_channel._record_customer(doc), customer)


def _phone():
	return "555" + "".join(random.choice("0123456789") for _ in range(7))


class TestWhatsAppContacts(unittest.TestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		self.point = "wa_contacts_" + uuid4().hex
		frappe.db.savepoint(self.point)
		self.enterContext(patch.object(contacts, "_site_region", return_value="MX"))
		from crm.api import outbox_bridge

		self.usable = self.enterContext(patch.object(outbox_bridge, "usable_send_account", return_value=True))

	def tearDown(self):
		frappe.db.rollback(save_point=self.point)

	def deal(self, mobile_no=None):
		name = uuid4().hex
		frappe.get_doc({"doctype": "CRM Deal", "name": name, "mobile_no": mobile_no}).db_insert()
		return name

	def contact(self, deal, *phones, is_primary=1, idx=1):
		name = uuid4().hex
		frappe.get_doc(
			{"doctype": "Contact", "name": name, "full_name": "Fictional " + name[:6], "mobile_no": phones[0]}
		).db_insert()
		for i, phone in enumerate(phones, 1):
			frappe.get_doc(
				{
					"doctype": "Contact Phone",
					"name": uuid4().hex,
					"parent": name,
					"parenttype": "Contact",
					"parentfield": "phone_nos",
					"idx": i,
					"phone": phone,
					"is_primary_mobile_no": int(i == 1),
				}
			).db_insert()
		frappe.get_doc(
			{
				"doctype": "CRM Contacts",
				"name": uuid4().hex,
				"parent": deal,
				"parenttype": "CRM Deal",
				"parentfield": "contacts",
				"idx": idx,
				"contact": name,
				"is_primary": is_primary,
			}
		).db_insert()
		return name

	def message(self, type, peer, hours_ago, account=None):
		field = "from" if type == "Incoming" else "to"
		frappe.get_doc(
			{
				"doctype": "WhatsApp Message",
				"name": uuid4().hex,
				"type": type,
				field: peer,
				"message": "Fictional",
				"content_type": "text",
				"whatsapp_account": account,
				"creation": add_to_date(now_datetime(), hours=-hours_ago),
			}
		).db_insert()

	def test_each_contact_number_is_a_tab_that_sends_where_the_customer_wrote(self):
		primary, second = _phone(), _phone()
		deal = self.deal()
		contact = self.contact(deal, primary, "+52 1 " + second)
		self.message("Outgoing", "52" + second, hours_ago=30, account="fictional-default")
		self.message("Incoming", "521" + second, hours_ago=2, account="fictional-branch")

		first, other = contacts.list_numbers("CRM Deal", deal)

		self.assertEqual((first["contact"], first["is_primary"], first["peer_key"]), (contact, 1, primary))
		self.assertEqual(first["phone"], "52" + primary)  # completed from the site's country
		self.assertFalse(first["has_whatsapp"])
		self.assertFalse(first["session_open"])
		self.assertEqual((other["is_primary"], other["peer_key"]), (0, second))
		self.assertEqual(other["phone"], "521" + second)
		self.assertEqual(other["whatsapp_account"], "fictional-branch")  # where the customer wrote
		self.assertIsNone(first["whatsapp_account"])
		self.assertEqual(other["whatsapp_state"], "yes")
		self.assertTrue(other["session_open"])

	def test_an_account_this_user_cannot_send_from_is_not_suggested(self):
		number = _phone()
		deal = self.deal(mobile_no=number)
		self.message("Incoming", "521" + number, hours_ago=1, account="fictional-inactive")
		self.usable.return_value = False

		(tab,) = contacts.list_numbers("CRM Deal", deal)

		self.assertIsNone(tab["whatsapp_account"])
		self.assertTrue(tab["session_open"])

	def test_spellings_of_one_phone_are_one_tab_and_outgoing_spelling_is_reused(self):
		number = _phone()
		deal = self.deal()
		self.contact(deal, "521" + number, "+52 " + number)
		self.message("Outgoing", "52" + number, hours_ago=48)

		(tab,) = contacts.list_numbers("CRM Deal", deal)

		self.assertEqual(tab["phone"], "52" + number)
		self.assertTrue(tab["has_whatsapp"])
		self.assertIsNone(tab["last_incoming"])
		self.assertFalse(tab["session_open"])

	def test_deal_without_contacts_uses_its_own_mobile(self):
		number = _phone()
		deal = self.deal(mobile_no=number)

		(tab,) = contacts.list_numbers("CRM Deal", deal)

		self.assertEqual((tab["contact"], tab["phone_display"], tab["peer_key"]), (None, number, number))

	def test_lead_is_a_single_tab_and_empty_records_have_none(self):
		number = _phone()
		lead = uuid4().hex
		frappe.get_doc(
			{"doctype": "CRM Lead", "name": lead, "lead_name": "Fictional lead", "mobile_no": number}
		).db_insert()

		(tab,) = contacts.list_numbers("CRM Lead", lead)

		self.assertEqual((tab["name"], tab["is_primary"]), ("Fictional lead", 1))
		self.assertEqual(contacts.list_numbers("CRM Deal", self.deal()), [])

	def test_operator_flag_only_says_no_without_an_exchange(self):
		self.assertEqual(contacts._wa_state(0, False), "no")
		self.assertEqual(contacts._wa_state(0, True), "yes")
		self.assertEqual(contacts._wa_state(None, False), "unknown")


class TestOptionalWhatsApp(unittest.TestCase):
	def test_numbers_do_not_depend_on_the_retired_extension(self):
		numbers = [{"phone": "5215550198765", "peer_key": "5550198765"}]
		with (
			patch.object(whatsapp, "validate_access") as access,
			patch.object(whatsapp_contacts, "list_numbers", return_value=numbers) as listed,
			patch.object(frappe, "get_installed_apps", return_value=["crm", "frappe_whatsapp"]),
		):
			self.assertEqual(whatsapp.get_deal_whatsapp_contacts("CRM Deal", "D1"), numbers)
			access.assert_called_once_with("CRM Deal", "D1")
			listed.assert_called_once_with("CRM Deal", "D1")

	def test_no_permission_is_rejected_before_any_number_lookup(self):
		with (
			patch.object(whatsapp, "validate_access", side_effect=frappe.PermissionError),
			patch.object(whatsapp_contacts, "list_numbers") as listed,
		):
			with self.assertRaises(frappe.PermissionError):
				whatsapp.get_deal_whatsapp_contacts("CRM Deal", "D1")
			listed.assert_not_called()

	def test_arbitrary_doctypes_rejected(self):
		with self.assertRaises(frappe.PermissionError):
			whatsapp.get_deal_whatsapp_contacts("User", "Administrator")


class WhatsAppReadFixture(OfferFixture):
	"""Reusable normal-controller fixture; no inherited test methods."""

	def setUp(self):
		super().setUp()
		self.previous_user = frappe.session.user
		frappe.set_user("Administrator")
		self.point = "whatsapp_read_" + uuid4().hex
		frappe.db.savepoint(self.point)
		self.callbacks = {
			name: getattr(frappe.db, name)
			for name in ("before_commit", "after_commit", "before_rollback", "after_rollback")
		}
		self.had_realtime = hasattr(frappe.local, "_realtime_log")
		self.realtime_log = getattr(frappe.local, "_realtime_log", None)
		for name in self.callbacks:
			setattr(frappe.db, name, CallbackManager())
		if self.had_realtime:
			del frappe.local._realtime_log
		self.addCleanup(self.restore_fixture)
		self.enterContext(
			patch("requests.sessions.Session.request", side_effect=AssertionError("No provider HTTP"))
		)
		self.enterContext(patch("frappe.sendmail"))
		self.enqueue = self.enterContext(patch("frappe.enqueue"))
		self.realtime = self.enterContext(patch("frappe.publish_realtime"))
		self.make_fixture()
		self.actor_a = self.user
		self.actor_b = self.make_user("b")
		self.outsider = self.make_user("outsider")
		frappe.db.set_single_value("FCRM Settings", "enable_sales_hierarchy", 0)
		if not frappe.db.has_column("WhatsApp Account", "doco_shop"):
			raise RuntimeError(
				"Two-account native scope fixture requires the normal Marketing account schema"
			)
		self.shops, self.accounts, self.grants = {}, {}, {}
		for label, actor in (("a", self.actor_a), ("b", self.actor_b)):
			self.shops[label] = frappe.get_doc(
				{"doctype": "Social Shop", "shop_name": f"Scope {self.key} {label}", "enabled": 1}
			).insert()
			self.grants[label] = frappe.get_doc(
				{
					"doctype": "User Permission",
					"user": actor,
					"allow": "Social Shop",
					"for_value": self.shops[label].name,
				}
			).insert()
			self.accounts[label] = frappe.get_doc(
				{
					"doctype": "WhatsApp Account",
					"account_name": f"Scope {self.key} {label}",
					"phone_id": "98" + str(int(uuid4().hex[:12], 16)),
					"mode": "Demo",
					"status": "Active",
					"doco_shop": self.shops[label].name,
					"is_default_incoming": 0,
					"is_default_outgoing": 0,
				}
			).insert()
		self.peer = "521" + str(int(uuid4().hex[:10], 16))
		self.message_a = self.make_message("a", "VISIBLE-A-" + self.key)
		# The native inbound hook homes this previously unscoped Deal in shop A.
		# Complete actor B's explicit parent grant after that normal lifecycle.
		self.deal.reload()
		self.assertEqual(self.deal.doco_shop, self.shops["a"].name)
		self.assertFalse(has_user_permission(self.deal, self.actor_b))
		# The public native assignment action also grants a read share when the
		# assignee's complete native permissions need it. A bare ToDo insert only
		# establishes CRM's assignment predicate, not that complete read grant.
		assign(
			{
				"assign_to": [self.actor_b],
				"doctype": "CRM Deal",
				"name": self.deal.name,
				"description": "Native two-account assignment",
			}
		)
		self.assertTrue(
			frappe.db.exists(
				"ToDo",
				{
					"reference_type": "CRM Deal",
					"reference_name": self.deal.name,
					"allocated_to": self.actor_b,
					"status": "Open",
				},
			)
		)
		self.assertTrue(
			frappe.get_list("CRM Deal", user=self.actor_b, filters={"name": self.deal.name}, pluck="name")
		)

		self.message_b = self.make_message("b", "SECRET-B-" + self.key)
		self.assertTrue(
			has_permission("CRM Deal", "read", doc=self.deal.name, user=self.actor_a, print_logs=False)
		)
		self.assertTrue(
			has_permission("CRM Deal", "read", doc=self.deal.name, user=self.actor_b, print_logs=False)
		)
		self.assertTrue(scope.can_read_message(self.message_a.name, self.actor_a))
		self.assertTrue(scope.can_read_message(self.message_b.name, self.actor_b))
		self.assertFalse(scope.can_read_message(self.message_b.name, self.actor_a))
		self.assertFalse(scope.can_read_message(self.message_a.name, self.actor_b))
		self.realtime.reset_mock()

	def make_user(self, label):
		return (
			frappe.get_doc(
				{
					"doctype": "User",
					"email": f"wa-{label}-{self.key}@example.invalid",
					"first_name": "Fictional " + label,
					"enabled": 1,
					"send_welcome_email": 0,
					"roles": [{"role": "Sales User"}],
				}
			)
			.insert()
			.name
		)

	def make_message(self, account, body, *, doctype="CRM Deal", name=None, peer=None):
		frappe.set_user("Administrator")
		return frappe.get_doc(
			{
				"doctype": "WhatsApp Message",
				"type": "Incoming",
				"from": peer or self.peer,
				"to": "5215550000099",
				"whatsapp_account": self.accounts[account].name,
				"message_type": "Manual",
				"content_type": "text",
				"message": body,
				"message_id": "wamid.fictional." + uuid4().hex,
				"reference_doctype": doctype,
				"reference_name": (name or self.deal.name) if doctype else None,
			}
		).insert()

	def revoke_account(self, label="a"):
		frappe.set_user("Administrator")
		frappe.delete_doc("User Permission", self.grants[label].name)
		frappe.clear_cache(user=self.actor_a if label == "a" else self.actor_b)

	def restrict_pipeline(self):
		frappe.set_user("Administrator")
		doc = frappe.get_doc("CRM Pipeline", self.pipeline.name)
		doc.set("roles", [{"role": "System Manager"}])
		doc.save()

	def notice(self, message=None, actor=None):
		return frappe.db.get_value(
			"CRM Notification",
			{"notification_type_doc": (message or self.message_a).name, "to_user": actor or self.actor_a},
			"name",
		)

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
				for actor in (
					getattr(self, "actor_a", None),
					getattr(self, "actor_b", None),
					getattr(self, "outsider", None),
				):
					if actor:
						frappe.clear_cache(user=actor)
				for doctype in (
					"FCRM Settings",
					"CRM Deal",
					"CRM Lead",
					"CRM Contacts",
					"Contact",
					"WhatsApp Message",
				):
					frappe.clear_cache(doctype=doctype)
			finally:
				for name, callbacks in self.callbacks.items():
					setattr(frappe.db, name, callbacks)
				if hasattr(frappe.local, "_realtime_log"):
					del frappe.local._realtime_log
				if self.had_realtime:
					frappe.local._realtime_log = self.realtime_log
				frappe.set_user(self.previous_user)


class TestWhatsAppReadScope(WhatsAppReadFixture, IntegrationTestCase):
	def test_thread_projects_only_actor_account_on_same_parent(self):
		for actor, visible, hidden in (
			(self.actor_a, self.message_a, self.message_b),
			(self.actor_b, self.message_b, self.message_a),
		):
			frappe.set_user(actor)
			rows = get_whatsapp_messages("CRM Deal", self.deal.name)
			self.assertIn(visible.name, [row.name for row in rows])
			serialized = frappe.as_json(rows)
			self.assertNotIn(hidden.name, serialized)
			self.assertNotIn(hidden.message, serialized)

	def test_generic_message_list_and_doc_keep_authorized_positive(self):
		frappe.set_user(self.actor_a)
		rows = frappe.get_list(
			"WhatsApp Message",
			filters={"name": ["in", [self.message_a.name, self.message_b.name]]},
			fields=["name", "message"],
		)
		self.assertEqual([row.name for row in rows], [self.message_a.name])
		frappe.get_doc("WhatsApp Message", self.message_a.name).check_permission("read")
		with self.assertRaises(frappe.PermissionError):
			frappe.get_doc("WhatsApp Message", self.message_b.name).check_permission("read")

	def test_sender_administrator_does_not_lend_account_authority(self):
		frappe.set_user("Administrator")
		self.assertTrue(scope.can_read_message(self.message_b.name, self.actor_b))
		self.assertFalse(scope.can_read_message(self.message_b.name, self.actor_a))
		self.assertFalse(scope.can_read_message(self.message_a.name, self.outsider))
		self.assertEqual(frappe.session.user, "Administrator")

	def test_exact_targeted_events_preserve_legacy_payload_without_body(self):
		scope.publish_message(self.message_a.name)
		calls = [call for call in self.realtime.call_args_list if call.args[0] == "whatsapp_message"]
		users = [call.kwargs["user"] for call in calls]
		self.assertIn(self.actor_a, users)
		self.assertIn("Administrator", users)
		self.assertNotIn(self.actor_b, users)
		self.assertNotIn(self.outsider, users)
		self.assertEqual(len(users), len(set(users)))
		for call in calls:
			self.assertEqual(call.kwargs["room"], "user:" + call.kwargs["user"])
			self.assertEqual(
				call.args[1],
				{
					"name": self.message_a.name,
					"type": "Incoming",
					"status": self.message_a.status or "",
					"inserted": False,
					"reference_doctype": "CRM Deal",
					"reference_name": self.deal.name,
					"phone": self.peer,
				},
			)
			self.assertNotIn(self.message_a.message, frappe.as_json(call.args[1]))

	def test_notification_created_only_for_current_recipient_without_body_copy(self):
		self.assertTrue(self.notice())
		self.assertFalse(self.notice(actor=self.actor_b))
		doc = frappe.get_doc("CRM Notification", self.notice())
		self.assertFalse(doc.message)
		self.assertNotIn(self.message_a.message, frappe.as_json(doc.as_dict()))
		frappe.set_user(self.actor_a)
		self.assertIn(doc.name, [row["name"] for row in get_notifications()])
		doc.check_permission("read")

	def test_notification_replay_does_not_duplicate_after_canonical_text(self):
		before = frappe.db.count("CRM Notification", {"notification_type_doc": self.message_a.name})
		name = self.notice()
		self.assertTrue(name)
		notify_agent(self.message_a)
		self.assertEqual(
			frappe.db.count("CRM Notification", {"notification_type_doc": self.message_a.name}), before
		)
		self.assertEqual(self.notice(), name)

	def test_account_revocation_hides_existing_bell_generic_and_thread(self):
		name = self.notice()
		self.revoke_account()
		frappe.set_user(self.actor_a)
		self.assertEqual(get_whatsapp_messages("CRM Deal", self.deal.name), [])
		self.assertNotIn(name, [row["name"] for row in get_notifications()])
		self.assertEqual(frappe.get_list("CRM Notification", filters={"name": name}), [])
		with self.assertRaises(frappe.PermissionError):
			frappe.get_doc("CRM Notification", name).check_permission("read")
		self.assertEqual(frappe.get_list("WhatsApp Message", filters={"name": self.message_a.name}), [])

	def test_parent_revocation_rechecks_both_events_and_notifications(self):
		name = self.notice()
		self.restrict_pipeline()
		self.assertFalse(
			has_permission("CRM Deal", "read", doc=self.deal.name, user=self.actor_a, print_logs=False)
		)
		scope.publish_message(self.message_a.name)
		publish_notification(name)
		self.assertFalse(
			any(call.kwargs.get("user") == self.actor_a for call in self.realtime.call_args_list)
		)
		frappe.set_user(self.actor_a)
		self.assertNotIn(name, [row["name"] for row in get_notifications()])
		with self.assertRaises(frappe.PermissionError):
			get_whatsapp_messages("CRM Deal", self.deal.name)

	def test_dispatch_callback_rechecks_revocation_after_registration(self):
		frappe.db.after_commit = CallbackManager()
		on_update(self.message_a, "on_update")
		self.assertFalse(
			any(
				call.args and call.args[0] in {"whatsapp_message", "crm_notification"}
				for call in self.realtime.call_args_list
			)
		)
		self.revoke_account()
		# Explicit callback drain, not evidence of a DB commit or delivered socket.
		frappe.db.after_commit.run()
		self.assertFalse(
			any(
				call.args
				and call.args[0] in {"whatsapp_message", "crm_notification"}
				and call.kwargs.get("user") == self.actor_a
				for call in self.realtime.call_args_list
			)
		)

	def test_disabled_recipient_receives_no_event_or_notification(self):
		user = frappe.get_doc("User", self.actor_a)
		user.enabled = 0
		user.save()
		self.assertFalse(scope.can_read_message(self.message_a.name, self.actor_a))
		scope.publish_message(self.message_a.name)
		publish_notification(self.notice())
		self.assertFalse(
			any(call.kwargs.get("user") == self.actor_a for call in self.realtime.call_args_list)
		)

	def test_inactive_account_remains_readable_without_send_authority(self):
		account = self.accounts["a"]
		account.status = "Inactive"
		account.save()
		self.assertTrue(scope.can_read_message(self.message_a.name, self.actor_a))
		frappe.set_user(self.actor_a)
		self.assertIn(
			self.message_a.name, [row.name for row in get_whatsapp_messages("CRM Deal", self.deal.name)]
		)

	def test_missing_account_binding_has_no_default_fallback(self):
		# Simulates an existing legacy row, not an identity-bearing fixture insert.
		self.message_a.db_set("whatsapp_account", None, update_modified=False)
		self.assertFalse(scope.can_read_message(self.message_a.name, self.actor_a))
		frappe.set_user(self.actor_a)
		self.assertEqual(frappe.get_list("WhatsApp Message", filters={"name": self.message_a.name}), [])

	def test_named_and_everyone_shares_cannot_resurrect_foreign_account(self):
		from frappe.share import add_docshare

		for everyone in (0, 1):
			with self.subTest(everyone=everyone):
				frappe.set_user("Administrator")
				add_docshare(
					"WhatsApp Message",
					self.message_b.name,
					user=self.actor_a if not everyone else None,
					everyone=everyone,
					read=1,
				)
				frappe.set_user(self.actor_a)
				self.assertFalse(
					has_permission("WhatsApp Message", "read", doc=self.message_b.name, print_logs=False)
				)
				self.assertEqual(
					frappe.get_list("WhatsApp Message", filters={"name": self.message_b.name}), []
				)
				with self.assertRaises(frappe.PermissionError):
					frappe.get_doc("WhatsApp Message", self.message_b.name).check_permission("read")

	def test_notification_share_cannot_restore_revoked_parent(self):
		from frappe.share import add_docshare

		name = self.notice()
		add_docshare("CRM Notification", name, user=self.actor_a, read=1)
		self.restrict_pipeline()
		frappe.set_user(self.actor_a)
		self.assertFalse(has_permission("CRM Notification", "read", doc=name, print_logs=False))
		self.assertEqual(frappe.get_list("CRM Notification", filters={"name": name}), [])

	def test_private_peer_is_denied_by_native_doc_and_sql_same_as_broker(self):
		frappe.get_doc(
			{
				"doctype": "Asistente Canal",
				"channel": "WhatsApp",
				"external_id": self.peer,
				"enabled": 0,
				"user": self.actor_a,
				"role": "Staff",
			}
		).insert()
		self.assertFalse(scope.can_read_message(self.message_a.name, self.actor_a))
		frappe.set_user(self.actor_a)
		self.assertEqual(get_whatsapp_messages("CRM Deal", self.deal.name), [])
		self.assertEqual(frappe.get_list("WhatsApp Message", filters={"name": self.message_a.name}), [])
		self.assertFalse(
			has_permission("WhatsApp Message", "read", doc=self.message_a.name, print_logs=False)
		)

	def _supplier_number(self, state):
		"""doco's «Proveedor Canal» row for this customer's number, when that app keeps suppliers here."""
		if not frappe.db.exists("DocType", "Proveedor Canal"):
			self.skipTest("doco.proveedores is not installed")
		supplier = frappe.get_doc(
			{"doctype": "Supplier", "supplier_name": f"Supplier {frappe.generate_hash(length=6)}"}
		).insert(ignore_permissions=True)
		return frappe.get_doc(
			{
				"doctype": "Proveedor Canal",
				"supplier": supplier.name,
				"canal": "WhatsApp",
				"clave": self.peer[-10:],
				"direccion": self.peer,
				"estado": state,
			}
		).insert(ignore_permissions=True)

	def test_a_suppliers_number_is_nobodys_customer(self):
		from crm.conversation_scope import is_undecided_peer, private_whatsapp_suffixes

		self.assertTrue(scope.can_read_message(self.message_a.name, self.actor_a))
		row = self._supplier_number("Preguntar")
		self.assertTrue(is_undecided_peer("WhatsApp", self.peer))
		self.assertTrue(scope.can_read_message(self.message_a.name, self.actor_a))
		row.db_set("estado", "Proveedor")
		self.assertIn(self.peer[-10:], private_whatsapp_suffixes())
		self.assertFalse(scope.can_read_message(self.message_a.name, self.actor_a))
		frappe.set_user(self.actor_a)
		self.assertEqual(get_whatsapp_messages("CRM Deal", self.deal.name), [])
		self.assertEqual(frappe.get_list("WhatsApp Message", filters={"name": self.message_a.name}), [])

	def test_non_whatsapp_notification_behavior_is_preserved(self):
		notify_user(
			{
				"owner": "Administrator",
				"assigned_to": self.actor_a,
				"notification_type": "Assignment",
				"message": "Fictional assignment",
				"notification_text": "Assigned",
				"reference_doctype": "CRM Deal",
				"reference_docname": self.deal.name,
				"redirect_to_doctype": "CRM Deal",
				"redirect_to_docname": self.deal.name,
			}
		)
		self.revoke_account()
		frappe.set_user(self.actor_a)
		rows = get_notifications()
		self.assertTrue(
			any(row["type"] == "Assignment" and row["reference_name"] == self.deal.name for row in rows)
		)

	def test_account_reconfiguration_does_not_lend_previous_shop(self):
		account = self.accounts["a"]
		account.doco_shop = self.shops["b"].name
		account.save()
		self.assertFalse(scope.can_read_message(self.message_a.name, self.actor_a))
		self.assertTrue(scope.can_read_message(self.message_a.name, self.actor_b))

	def test_batches_keep_all_eligible_rows_without_a_global_cap(self):
		frappe.set_user(self.actor_a)
		# Batch-size reduction is a pagination-control double, never authorization.
		with patch.object(scope, "BATCH_SIZE", 1):
			self.assertEqual(
				[
					row.name
					for row in scope.rows(
						"WhatsApp Message",
						[["name", "in", [self.message_a.name, self.message_b.name]]],
						["name"],
					)
				],
				sorted([self.message_a.name, self.message_b.name]),
			)
			self.assertIn(
				self.message_a.name, [row.name for row in get_whatsapp_messages("CRM Deal", self.deal.name)]
			)

	def test_infrastructure_failure_is_not_treated_as_permission_denial(self):
		# Fault injection only: authority is not doubled in the other native cases.
		with patch("crm.api.conversations._authorize", side_effect=RuntimeError("fictional outage")):
			with self.assertRaises(RuntimeError):
				scope.can_read_message(self.message_a.name, self.actor_a)

	def test_helper_is_not_a_whitelisted_identifier_oracle(self):
		self.assertNotIn(scope.can_read_message, frappe.whitelisted)
		self.assertNotIn(scope.message_query, frappe.whitelisted)

	def test_native_count_uses_same_account_scope_as_document_read(self):
		frappe.set_user(self.actor_a)
		rows = frappe.get_list(
			"WhatsApp Message",
			filters={"name": ["in", [self.message_a.name, self.message_b.name]]},
			fields=[{"COUNT": "*", "as": "amount"}],
			order_by=None,
		)
		self.assertEqual(rows[0].amount, 1)

	def test_generic_client_get_cannot_bypass_account_boundary(self):
		from frappe.client import get

		frappe.set_user(self.actor_a)
		self.assertEqual(get("WhatsApp Message", self.message_a.name)["name"], self.message_a.name)
		with self.assertRaises(frappe.PermissionError):
			get("WhatsApp Message", self.message_b.name)

	def test_strict_peer_grammar_matches_native_sql_for_legacy_malformed_rows(self):
		for malformed in (self.peer + "\n", "１２３", "١٢٣", "+" + self.peer, "123 456"):
			with self.subTest(grammar="invalid"):
				frappe.set_user("Administrator")
				# Existing malformed legacy evidence must remain invisible, not be normalized.
				self.message_a.db_set("from", malformed, update_modified=False)
				self.assertFalse(scope.can_read_message(self.message_a.name, self.actor_a))
				frappe.set_user(self.actor_a)
				self.assertEqual(
					frappe.get_list("WhatsApp Message", filters={"name": self.message_a.name}), []
				)
				self.assertFalse(
					has_permission("WhatsApp Message", "read", doc=self.message_a.name, print_logs=False)
				)

	def test_historical_private_peer_and_address_alias_sql_parity(self):
		frappe.get_doc(
			{"doctype": "Books Chat Log", "chat_id": "wa:" + self.peer, "kind": "fictional privacy evidence"}
		).insert()
		self.assertFalse(scope.can_read_message(self.message_a.name, self.actor_a))
		frappe.set_user(self.actor_a)
		self.assertEqual(frappe.get_list("WhatsApp Message", filters={"name": self.message_a.name}), [])
		other = self.make_message("a", "Still public", peer=self.peer + "1")
		self.assertTrue(scope.can_read_message(other.name, self.actor_a))
		frappe.set_user(self.actor_a)
		self.assertEqual(
			[row.name for row in frappe.get_list("WhatsApp Message", filters={"name": other.name})],
			[other.name],
		)

	def make_linked_lead(self, *, denied=False):
		frappe.set_user("Administrator")
		lead = frappe.get_doc(
			{
				"doctype": "CRM Lead",
				"first_name": "Linked" + self.key,
				"lead_owner": "Administrator" if denied else self.actor_a,
			}
		).insert()
		self.deal.reload()
		self.deal.lead = lead.name
		self.deal.save()
		return lead

	def test_linked_lead_messages_need_both_current_parent_scopes(self):
		lead = self.make_linked_lead()
		message = self.make_message("a", "LEAD-VISIBLE-" + self.key, doctype="CRM Lead", name=lead.name)
		frappe.set_user(self.actor_a)
		self.assertIn(message.name, [row.name for row in get_whatsapp_messages("CRM Deal", self.deal.name)])

	def test_denied_linked_lead_does_not_lend_history_to_readable_deal(self):
		lead = self.make_linked_lead(denied=True)
		message = self.make_message("a", "LEAD-SECRET-" + self.key, doctype="CRM Lead", name=lead.name)
		# Shop A membership admits its shared Lead pool regardless of owner. Use
		# a native Lead-only restriction, leaving the containing Deal readable.
		allowed = frappe.get_doc(
			{"doctype": "CRM Lead", "first_name": "Allowed " + self.key, "lead_owner": self.actor_a}
		).insert()
		frappe.get_doc(
			{
				"doctype": "User Permission",
				"user": self.actor_a,
				"allow": "CRM Lead",
				"for_value": allowed.name,
				"apply_to_all_doctypes": 0,
				"applicable_for": "CRM Lead",
			}
		).insert()
		frappe.clear_cache(user=self.actor_a)
		self.assertFalse(
			has_permission("CRM Lead", "read", doc=lead.name, user=self.actor_a, print_logs=False)
		)
		frappe.set_user(self.actor_a)
		self.assertEqual(frappe.get_list("CRM Lead", filters={"name": lead.name}, pluck="name"), [])
		self.assertTrue(has_permission("CRM Deal", "read", doc=self.deal.name, print_logs=False))
		rows = get_whatsapp_messages("CRM Deal", self.deal.name)
		self.assertNotIn(message.name, frappe.as_json(rows))
		self.assertNotIn(message.message, frappe.as_json(rows))
		self.assertIn(self.message_a.name, [row.name for row in rows])

	def test_masked_parent_lead_link_does_not_expand_history(self):
		from frappe.custom.doctype.property_setter.property_setter import make_property_setter

		lead = self.make_linked_lead()
		message = self.make_message("a", "MASKED-LEAD-SECRET-" + self.key, doctype="CRM Lead", name=lead.name)
		make_property_setter("CRM Deal", "lead", "mask", 1, "Check")
		frappe.clear_cache(doctype="CRM Deal")
		frappe.set_user(self.actor_a)
		self.assertFalse(scope.readable_field("CRM Deal", "lead"))
		rows = get_whatsapp_messages("CRM Deal", self.deal.name)
		self.assertNotIn(message.name, frappe.as_json(rows))
		self.assertNotIn(message.message, frappe.as_json(rows))

	def test_parent_name_mask_preserves_safe_admitted_peer_fallback(self):
		from frappe.custom.doctype.property_setter.property_setter import make_property_setter

		from crm.api.whatsapp import get_from_name

		lead = self.make_linked_lead()
		message = self.make_message("a", "Visible text", doctype="CRM Lead", name=lead.name)
		for field in ("first_name", "last_name"):
			make_property_setter("CRM Lead", field, "mask", 1, "Check")
		frappe.clear_cache(doctype="CRM Lead")
		frappe.set_user(self.actor_a)
		self.assertEqual(get_from_name(message), self.peer)
		self.assertNotIn(lead.first_name, frappe.as_json(get_whatsapp_messages("CRM Lead", lead.name)))

	def test_notification_generic_client_get_rechecks_revocation(self):
		from frappe.client import get

		name = self.notice()
		frappe.set_user(self.actor_a)
		self.assertEqual(get("CRM Notification", name)["name"], name)
		self.revoke_account()
		frappe.set_user(self.actor_a)
		with self.assertRaises(frappe.PermissionError):
			get("CRM Notification", name)

	def test_notification_callback_retains_user_room_inside_task_context(self):
		previous = getattr(frappe.local, "task_id", None)
		frappe.local.task_id = "fictional-task"
		try:
			publish_notification(self.notice())
		finally:
			frappe.local.task_id = previous
		call = self.realtime.call_args
		self.assertEqual(call.args, ("crm_notification",))
		self.assertEqual(call.kwargs, {"user": self.actor_a, "room": "user:" + self.actor_a})

	def test_masked_peer_field_is_not_disclosed_by_realtime(self):
		from frappe.custom.doctype.property_setter.property_setter import make_property_setter

		make_property_setter("WhatsApp Message", "from", "mask", 1, "Check")
		frappe.clear_cache(doctype="WhatsApp Message")
		self.assertFalse(scope.readable_field("WhatsApp Message", "from", self.actor_a))
		self.assertTrue(scope.readable_field("WhatsApp Message", "from", "Administrator"))
		scope.publish_message(self.message_a.name)
		self.assertFalse(
			any(call.kwargs.get("user") == self.actor_a for call in self.realtime.call_args_list)
		)

	def test_masked_body_is_not_returned_by_thread_projection(self):
		from frappe.custom.doctype.property_setter.property_setter import make_property_setter

		make_property_setter("WhatsApp Message", "message", "mask", 1, "Check")
		frappe.clear_cache(doctype="WhatsApp Message")
		frappe.set_user(self.actor_a)
		self.assertFalse(scope.readable_field("WhatsApp Message", "message"))
		rows = get_whatsapp_messages("CRM Deal", self.deal.name)
		self.assertIn(self.message_a.name, [row.name for row in rows])
		self.assertNotIn(self.message_a.message, frappe.as_json(rows))

	def test_higher_level_body_is_not_returned_by_thread_projection(self):
		from frappe.custom.doctype.property_setter.property_setter import make_property_setter

		make_property_setter("WhatsApp Message", "message", "permlevel", 1, "Int")
		frappe.clear_cache(doctype="WhatsApp Message")
		frappe.set_user(self.actor_a)
		self.assertFalse(scope.readable_field("WhatsApp Message", "message"))
		rows = get_whatsapp_messages("CRM Deal", self.deal.name)
		self.assertIn(self.message_a.name, [row.name for row in rows])
		self.assertNotIn(self.message_a.message, frappe.as_json(rows))

	def test_masked_parent_contact_table_cannot_reconstruct_sender_label(self):
		from frappe.custom.doctype.property_setter.property_setter import make_property_setter

		from crm.api.whatsapp import get_from_name

		contact = frappe.get_doc({"doctype": "Contact", "first_name": "PRIVATE-SENDER-" + self.key}).insert()
		self.deal.reload()
		self.deal.append("contacts", {"contact": contact.name, "is_primary": 1})
		self.deal.save()
		frappe.set_user(self.actor_a)
		self.assertEqual(get_from_name(self.message_a), contact.full_name)
		frappe.set_user("Administrator")
		make_property_setter("CRM Deal", "contacts", "mask", 1, "Check")
		make_property_setter("CRM Deal", "lead_name", "mask", 1, "Check")
		frappe.clear_cache(doctype="CRM Deal")
		frappe.set_user(self.actor_a)
		self.assertEqual(get_from_name(self.message_a), self.peer)
		self.assertNotIn(contact.full_name, frappe.as_json(get_whatsapp_messages("CRM Deal", self.deal.name)))

	def test_private_address_alias_has_same_native_sql_denial(self):
		frappe.get_doc(
			{
				"doctype": "Asistente Canal",
				"channel": "WhatsApp",
				"external_id": self.peer + "1",
				"address": "wa:" + self.peer,
				"enabled": 0,
				"user": self.actor_a,
				"role": "Staff",
			}
		).insert()
		self.assertFalse(scope.can_read_message(self.message_a.name, self.actor_a))
		frappe.set_user(self.actor_a)
		self.assertEqual(frappe.get_list("WhatsApp Message", filters={"name": self.message_a.name}), [])

	def test_legacy_notification_body_copy_cannot_bypass_current_source_field_mask(self):
		from frappe.client import get
		from frappe.custom.doctype.property_setter.property_setter import make_property_setter

		name = self.notice()
		# Preserve an old-format fixture row; production never rewrites historical copies.
		frappe.db.set_value("CRM Notification", name, "message", self.message_a.message)
		frappe.set_user(self.actor_a)
		self.assertEqual(get("CRM Notification", name)["message"], self.message_a.message)
		frappe.set_user("Administrator")
		make_property_setter("WhatsApp Message", "message", "mask", 1, "Check")
		frappe.clear_cache(doctype="WhatsApp Message")
		frappe.set_user(self.actor_a)
		self.assertNotIn(name, [row["name"] for row in get_notifications()])
		self.assertEqual(frappe.get_list("CRM Notification", filters={"name": name}), [])
		with self.assertRaises(frappe.PermissionError):
			get("CRM Notification", name)

	def attach_sender_contact(self):
		frappe.set_user("Administrator")
		contact = frappe.get_doc(
			{
				"doctype": "Contact",
				"first_name": "LINKED-SECRET-" + self.key,
				"phone_nos": [{"phone": "+12025550199", "is_primary_mobile_no": 1}],
			}
		).insert()
		contact.reload()
		self.deal.reload()
		self.deal.append(
			"contacts",
			{
				"contact": contact.name,
				"full_name": contact.full_name,
				"mobile_no": contact.mobile_no,
				"is_primary": 1,
			},
		)
		self.deal.save()
		self.assertTrue(self.deal.contacts[0].full_name)
		self.assertFalse(
			self.deal.lead_name,
			"Fixture must not confuse independently readable parent copies with derived Contact labels",
		)
		return contact

	def test_denied_linked_contact_cannot_leak_through_whatsapp_sender_label(self):
		from crm.api.whatsapp import get_from_name

		contact = self.attach_sender_contact()
		# The old UI used lead_name only when there was no contact relationship.
		# An independently stored copy must not undo a withheld Contact label.
		self.deal.lead_name = contact.full_name
		self.deal.save()
		self.deal.reload()
		self.assertEqual(self.deal.lead_name, contact.full_name)
		allowed = frappe.get_doc({"doctype": "Contact", "first_name": "Other scope " + self.key}).insert()
		frappe.get_doc(
			{
				"doctype": "User Permission",
				"user": self.actor_a,
				"allow": "Contact",
				"for_value": allowed.name,
				"apply_to_all_doctypes": 0,
				"applicable_for": "Contact",
			}
		).insert()
		frappe.clear_cache(user=self.actor_a)
		frappe.set_user(self.actor_a)
		self.assertFalse(has_permission("Contact", "read", doc=contact.name, print_logs=False))
		self.assertEqual(frappe.get_list("Contact", filters={"name": contact.name}), [])
		self.assertEqual(get_from_name(self.message_a), self.peer)
		serialized = frappe.as_json(get_whatsapp_messages("CRM Deal", self.deal.name))
		for value in (contact.name, contact.full_name, contact.mobile_no):
			self.assertNotIn(value, serialized)

	def test_masked_linked_contact_fields_cannot_return_via_stored_child_copy(self):
		from frappe.custom.doctype.property_setter.property_setter import make_property_setter

		from crm.api.whatsapp import get_from_name

		contact = self.attach_sender_contact()
		frappe.set_user(self.actor_a)
		self.assertEqual(get_from_name(self.message_a), contact.full_name)
		frappe.set_user("Administrator")
		for field in ("full_name", "mobile_no"):
			make_property_setter("Contact", field, "mask", 1, "Check")
		frappe.clear_cache(doctype="Contact")
		frappe.set_user(self.actor_a)
		self.assertEqual(get_from_name(self.message_a), self.peer)
		serialized = frappe.as_json(get_whatsapp_messages("CRM Deal", self.deal.name))
		self.assertNotIn(contact.full_name, serialized)
		self.assertNotIn(contact.mobile_no, serialized)

	def test_direct_label_helper_does_not_restore_masked_original_peer(self):
		from frappe.custom.doctype.property_setter.property_setter import make_property_setter

		from crm.api.whatsapp import get_from_name

		orphan = self.make_message("a", "Orphan body", doctype=None)
		make_property_setter("WhatsApp Message", "from", "mask", 1, "Check")
		frappe.clear_cache(doctype="WhatsApp Message")
		frappe.set_user(self.actor_a)
		self.assertEqual(orphan.get("from"), self.peer)
		self.assertEqual(get_from_name(orphan), "")

	def test_notification_sql_scope_does_not_enumerate_notification_ids(self):
		from crm.fcrm.doctype.crm_notification.crm_notification import get_permission_query_conditions

		frappe.set_user(self.actor_a)
		# Read-only query spy; every authority decision still uses native records.
		with patch.object(scope, "rows", wraps=scope.rows) as batches:
			condition = get_permission_query_conditions(self.actor_a)
		self.assertTrue(condition)
		self.assertNotIn("CRM Notification", [call.args[0] for call in batches.call_args_list])
		self.assertIn(self.notice(), [row["name"] for row in get_notifications()])

	def check_hidden_reference_projection(self, property_name, value, property_type):
		from frappe.client import get
		from frappe.custom.doctype.property_setter.property_setter import make_property_setter

		from crm.api.whatsapp import get_from_name

		lead = self.make_linked_lead()
		message = self.make_message("a", "Visible reference-masked body", doctype="CRM Lead", name=lead.name)
		notification = self.notice(message)
		self.assertTrue(notification)
		frappe.set_user(self.actor_a)
		self.assertEqual(get_from_name(message), lead.first_name)
		self.assertIn(notification, [row["name"] for row in get_notifications()])
		frappe.set_user("Administrator")
		for field in ("reference_doctype", "reference_name"):
			make_property_setter("WhatsApp Message", field, property_name, value, property_type)
		frappe.clear_cache(doctype="WhatsApp Message")
		frappe.set_user(self.actor_a)
		self.assertFalse(scope.readable_reference_fields())
		self.assertTrue(scope.can_read_message(message.name))
		self.assertEqual(get_from_name(message), self.peer)
		rows = get_whatsapp_messages("CRM Lead", lead.name)
		self.assertIn(message.name, [row.name for row in rows])
		serialized = frappe.as_json(rows)
		self.assertNotIn(lead.first_name, serialized)
		self.assertNotIn(lead.name, serialized)
		self.assertNotIn(notification, [row["name"] for row in get_notifications()])
		self.assertEqual(frappe.get_list("CRM Notification", filters={"name": notification}), [])
		with self.assertRaises(frappe.PermissionError):
			get("CRM Notification", notification)
		# A subsequent event must not disclose the same hidden edge either.
		self.realtime.reset_mock()
		scope.publish_message(message.name)
		publish_notification(notification)
		self.assertFalse(
			any(call.kwargs.get("user") == self.actor_a for call in self.realtime.call_args_list)
		)

	def test_masked_source_reference_edge_cannot_be_copied_into_label_or_notification(self):
		self.check_hidden_reference_projection("mask", 1, "Check")

	def test_higher_level_source_reference_edge_cannot_be_copied_into_label_or_notification(self):
		self.check_hidden_reference_projection("permlevel", 1, "Int")

	def register_transcript_projection(self):
		from frappe.utils.password import set_encrypted_password

		from crm.api.outbox_bridge import project_transcript

		frappe.set_user("Administrator")
		# A normal outgoing controller insert uses the account's native Demo
		# transport; only its fictional credential is needed before that transport.
		set_encrypted_password("WhatsApp Account", self.accounts["a"].name, "fictional-unused", "token")
		row = frappe.get_doc(
			{
				"doctype": "WhatsApp Message",
				"type": "Outgoing",
				"to": self.peer,
				"whatsapp_account": self.accounts["a"].name,
				"message": "Fictional projected reply",
				"content_type": "text",
				"reference_doctype": "CRM Deal",
				"reference_name": self.deal.name,
			}
		).insert()
		self.assertTrue(row.is_demo)
		frappe.db.after_commit = CallbackManager()
		self.realtime.reset_mock()
		# Exercise the production projection entry point. Outbox acceptance is
		# covered in test_outbox; recipient authority stays fully native.
		project_transcript(
			frappe._dict(
				name="fictional-projection-" + self.key,
				transcript_message=row.name,
				state="Accepted",
				provider_message_id="wamid.projected." + self.key,
			)
		)
		self.assertFalse(self.realtime.called)
		row.reload()
		self.assertEqual((row.status, row.message_id), ("Success", "wamid.projected." + self.key))
		return row

	def projected_recipients(self):
		# Drain the registered callback without committing this test's fixture.
		frappe.db.after_commit.run()
		calls = [call for call in self.realtime.call_args_list if call.args[0] == "whatsapp_message"]
		self.assertTrue(calls)
		for call in calls:
			self.assertEqual(call.kwargs["room"], "user:" + call.kwargs["user"])
			self.assertNotIn("doctype", call.kwargs)
			self.assertNotIn("docname", call.kwargs)
			self.assertEqual(call.args[1]["phone"], self.peer)
		return {call.kwargs["user"] for call in calls}

	def test_transcript_projection_uses_current_account_recipients_after_commit(self):
		self.register_transcript_projection()
		users = self.projected_recipients()
		self.assertIn(self.actor_a, users)
		self.assertNotIn(self.actor_b, users)
		self.assertNotIn(self.outsider, users)

	def test_transcript_projection_rechecks_account_revocation_before_dispatch(self):
		self.register_transcript_projection()
		self.revoke_account()
		users = self.projected_recipients()
		self.assertNotIn(self.actor_a, users)
		self.assertNotIn(self.actor_b, users)

	def test_transcript_projection_rechecks_parent_revocation_before_dispatch(self):
		self.register_transcript_projection()
		self.restrict_pipeline()
		users = self.projected_recipients()
		self.assertNotIn(self.actor_a, users)
		self.assertNotIn(self.actor_b, users)

	def test_transcript_projection_reloads_message_binding_before_dispatch(self):
		row = self.register_transcript_projection()
		# A stored binding correction between registration and delivery must not
		# retain the old account's recipients through captured presentation data.
		row.db_set("whatsapp_account", self.accounts["b"].name, update_modified=False)
		users = self.projected_recipients()
		self.assertNotIn(self.actor_a, users)
		self.assertIn(self.actor_b, users)


class TestWhatsAppMessagePermissionHook(IntegrationTestCase):
	"""Frappe's has_controller_permissions denies on any falsy hook result."""

	def test_readable_message_never_denies_native_write_or_create(self):
		doc = frappe._dict(doctype="WhatsApp Message", name="readable")
		with patch.object(scope, "can_read_message", return_value=True):
			for ptype in ("read", "select", "write", "delete", "share", "email", "print", "create"):
				self.assertIs(scope.message_permission(doc, ptype=ptype), True, ptype)

	def test_unreadable_message_denies_every_existing_record_action(self):
		doc = frappe._dict(doctype="WhatsApp Message", name="foreign")
		with patch.object(scope, "can_read_message", return_value=False):
			for ptype in ("read", "select", "write", "delete", "share"):
				self.assertIs(scope.message_permission(doc, ptype=ptype), False, ptype)
			self.assertIs(scope.message_permission(doc, ptype="create"), True)


DOCTYPES = ("WhatsApp Message", "WhatsApp Templates", "WhatsApp Settings")

ROLES = ("Sales Manager", "Sales User")


class TestWhatsAppRoleInstall(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		if not {"crm", "frappe_whatsapp"}.issubset(frappe.get_installed_apps()):
			raise RuntimeError("Role lifecycle tests require the actual CRM+WhatsApp app graph")
		self.enterContext(patch("frappe.sendmail"))
		self.enterContext(patch("frappe.enqueue"))
		self.enterContext(
			patch("requests.sessions.Session.request", side_effect=AssertionError("No provider requests"))
		)
		self.point = "wa_roles_" + uuid4().hex
		frappe.db.savepoint(self.point)
		self.addCleanup(self.restore)
		# Remove only the tested defaults inside this rollback-isolated fixture.
		frappe.db.delete("Custom DocPerm", {"parent": ["in", DOCTYPES], "role": ["in", ROLES]})
		self.clear()
		self.actor = (
			frappe.get_doc(
				{
					"doctype": "User",
					"email": "wa-install-" + uuid4().hex + "@example.invalid",
					"first_name": "Fictional channel reader",
					"send_welcome_email": 0,
					"roles": [{"role": "Sales User"}],
				}
			)
			.insert()
			.name
		)

	def clear(self):
		for doctype in DOCTYPES:
			frappe.clear_cache(doctype=doctype)

	def restore(self):
		frappe.set_user("Administrator")
		frappe.db.rollback(save_point=self.point)
		self.clear()
		if getattr(self, "actor", None):
			frappe.clear_cache(user=self.actor)

	def grants(self):
		return frappe.get_all(
			"Custom DocPerm",
			filters={"parent": ["in", DOCTYPES], "role": ["in", ROLES]},
			fields=["name", "parent", "role", "read", "write", "create"],
		)

	def test_canonical_setup_supplies_native_read_and_field_admission(self):
		self.assertFalse(has_permission("WhatsApp Message", "read", user=self.actor, print_logs=False))
		# Native Custom DocPerm defaults read to 1 even when add_permission is
		# called with ptype="write". Do not treat a later read=0 as legacy damage.
		self.assertEqual(int(frappe.get_meta("Custom DocPerm").get_field("read").default), 1)
		add_roles()
		self.assertEqual(len(self.grants()), 6)
		self.assertTrue(all(row.write and row.create for row in self.grants()))
		for row in self.grants():
			self.assertTrue(row.read)
		self.assertTrue(has_permission("WhatsApp Message", "read", user=self.actor, print_logs=False))
		self.assertTrue(
			{"message", "from", "reference_doctype", "reference_name"}.issubset(
				get_permitted_fields("WhatsApp Message", user=self.actor, permission_type="read")
			)
		)

	def test_connector_installed_after_crm_uses_same_defaults(self):
		after_app_install("frappe_whatsapp")
		self.assertEqual(len(self.grants()), 6)
		for row in self.grants():
			self.assertTrue(row.read)
		self.assertIn("crm.api.whatsapp.after_app_install", frappe.get_hooks("after_app_install"))

	def test_unrelated_app_install_does_not_create_channel_grants(self):
		after_app_install("erpnext")
		self.assertEqual(self.grants(), [])

	def test_repeated_setup_preserves_explicit_read_revocation(self):
		add_roles()
		update_permission_property("WhatsApp Message", "Sales User", 0, "read", 0)
		before = self.grants()
		add_roles()
		after_app_install("frappe_whatsapp")
		self.assertEqual(self.grants(), before)
		self.assertFalse(has_permission("WhatsApp Message", "read", user=self.actor, print_logs=False))

	def test_canonical_setup_preserves_all_existing_write_only_rules(self):
		add_roles()
		for row in self.grants():
			frappe.get_doc("Custom DocPerm", row.name).update({"read": 0}).save()
		before = {row.name: frappe.get_doc("Custom DocPerm", row.name).as_dict() for row in self.grants()}
		add_roles()
		after_app_install("frappe_whatsapp")
		self.assertEqual(
			{row.name: frappe.get_doc("Custom DocPerm", row.name).as_dict() for row in self.grants()}, before
		)
		self.assertFalse(has_permission("WhatsApp Message", "read", user=self.actor, print_logs=False))

	def test_canonical_setup_does_not_expand_an_owner_only_custom_rule(self):
		owner_rule = frappe.get_doc(
			{
				"doctype": "Custom DocPerm",
				"parent": "WhatsApp Message",
				"parenttype": "DocType",
				"parentfield": "permissions",
				"role": "Sales User",
				"permlevel": 0,
				"if_owner": 1,
				"read": 0,
				"write": 1,
				"select": 1,
			}
		).insert()
		before = owner_rule.reload().as_dict()
		add_roles()
		after_app_install("frappe_whatsapp")
		self.assertEqual(owner_rule.reload().as_dict(), before)
		self.assertFalse(
			frappe.db.exists(
				"Custom DocPerm",
				{"parent": "WhatsApp Message", "role": "Sales User", "permlevel": 0, "if_owner": 0},
			)
		)


_PHONE = "+5215559990042"


def _status(status_type: str) -> str:
	# Hidden stages refuse new entry; fixtures use a visible one.
	name = frappe.db.get_value("CRM Deal Status", {"type": status_type, "hidden": 0}, "name")
	assert name, f"site has no CRM Deal Status of type {status_type}"
	return name


# Plain unittest.TestCase on purpose: FrappeTestCase's lazy test-record loader
# pulls ERPNext fixtures (_Test Product Bundle Item) that don't build on the
# doco sites. Taller's suites use the same pattern.
class TestWhatsAppRouting(unittest.TestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		self.contact = frappe.get_doc(
			{
				"doctype": "Contact",
				"first_name": "Routing Ladder Test",
				"phone_nos": [{"phone": _PHONE, "is_primary_mobile_no": 1}],
			}
		)
		self.contact.flags.ignore_permissions = True
		self.contact.insert()

	def tearDown(self):
		frappe.db.rollback()

	def _deal(self, status_type="Open", modified=None):
		deal = frappe.get_doc(
			{
				"doctype": "CRM Deal",
				"status": _status(status_type),
				"contacts": [{"contact": self.contact.name, "is_primary": 1}],
			}
		)
		deal.flags.ignore_permissions = True
		deal.insert()
		if modified:
			# Backdate below the ORM (set_value would re-stamp modified).
			frappe.db.sql(
				"UPDATE `tabCRM Deal` SET modified=%s WHERE name=%s",
				(modified, deal.name),
			)
		return deal.name

	def test_open_deal_wins_over_newer_terminal(self):
		won = self._deal("Won")
		open_deal = self._deal("Open", modified=add_days(now_datetime(), -3))
		self.assertLess(
			frappe.db.get_value("CRM Deal", open_deal, "modified"),
			frappe.db.get_value("CRM Deal", won, "modified"),
		)
		self.assertEqual(resolve_reference_for_number(_PHONE), (open_deal, "CRM Deal"))

	def test_multiple_open_parents_remain_unresolved(self):
		self._deal("Open", modified=add_days(now_datetime(), -10))
		self._deal("Open")
		self.assertEqual(resolve_reference_for_number(_PHONE), (None, None))

	def test_recent_terminal_within_grace(self):
		won = self._deal("Won", modified=add_days(now_datetime(), -(POST_SALE_GRACE_DAYS - 2)))
		self.assertEqual(resolve_reference_for_number(_PHONE), (won, "CRM Deal"))

	def test_old_terminal_is_orphan(self):
		self._deal("Won", modified=add_days(now_datetime(), -(POST_SALE_GRACE_DAYS + 30)))
		self.assertEqual(resolve_reference_for_number(_PHONE), (None, None))

	def test_old_terminal_with_active_warranty_wins(self):
		if "taller" not in frappe.get_installed_apps():
			self.skipTest("taller not installed")
		won = self._deal("Won", modified=add_days(now_datetime(), -(POST_SALE_GRACE_DAYS + 30)))
		ro = frappe.get_doc(
			{
				"doctype": "Repair Order",
				"status": "Recibido",
				"client": self.contact.name,
				"falla_reportada": "routing warranty test",
			}
		)
		ro.flags.ignore_permissions = True
		ro.flags.ignore_mandatory = True
		# Suppress side-effect hooks (deal auto-spawn would fabricate a SECOND
		# open deal and break the ladder assertion).
		ro.flags.via_deal_creation = True
		ro.insert()
		frappe.db.set_value(
			"Repair Order",
			ro.name,
			"warranty_expires_on",
			add_days(now_datetime(), 30),
			update_modified=False,
		)
		deal = frappe.get_doc("CRM Deal", won)
		deal.append("repair_orders", {"repair_order": ro.name})
		deal.flags.ignore_permissions = True
		deal.flags.ignore_validate = True
		deal.save()
		# Re-backdate: the save above re-stamped modified into the grace window.
		frappe.db.sql(
			"UPDATE `tabCRM Deal` SET modified=%s WHERE name=%s",
			(add_days(now_datetime(), -(POST_SALE_GRACE_DAYS + 30)), won),
		)
		self.assertEqual(resolve_reference_for_number(_PHONE), (won, "CRM Deal"))

	def test_unknown_number_is_orphan(self):
		self.assertEqual(resolve_reference_for_number("+5215550000000"), (None, None))

	def test_mx_prefix_variant_resolves_by_trailing_digits(self):
		"""WhatsApp `from` = 521XXXXXXXXXX vs contact stored +52 XX… — the upstream substring LIKE misses both directions; the trailing-10 fallback must still land the open deal (the prod bug: real customers with open deals resolved as orphans)."""
		contact = frappe.get_doc(
			{
				"doctype": "Contact",
				"first_name": "Routing MX Prefix Test",
				"phone_nos": [{"phone": "+52 5559990088", "is_primary_mobile_no": 1}],
			}
		)
		contact.flags.ignore_permissions = True
		contact.insert()
		deal = frappe.get_doc(
			{
				"doctype": "CRM Deal",
				"status": _status("Open"),
				"contacts": [{"contact": contact.name, "is_primary": 1}],
			}
		)
		deal.flags.ignore_permissions = True
		deal.insert()
		self.assertEqual(resolve_reference_for_number("5215559990088"), (deal.name, "CRM Deal"))


class TestInboundAttributionLadder(unittest.TestCase):
	"""System ladder for unreferenced inbounds: newest open deal wins, then the post-sale window, then the lead; long-closed deals are never resurrected."""

	def setUp(self):
		frappe.set_user("Administrator")
		self.phone = "+5215559990043"
		self.contact = frappe.get_doc(
			{
				"doctype": "Contact",
				"first_name": "Inbound Ladder Test",
				"phone_nos": [{"phone": self.phone, "is_primary_mobile_no": 1}],
			}
		)
		self.contact.flags.ignore_permissions = True
		self.contact.insert()

	def tearDown(self):
		frappe.db.rollback()

	def _deal(self, status_type="Open", modified=None):
		return TestWhatsAppRouting._deal(self, status_type, modified)

	def test_newest_open_deal_wins(self):
		self._deal("Open", modified=add_days(now_datetime(), -10))
		newest = self._deal("Open")
		self.assertEqual(resolve_inbound_reference(self.phone), (newest, "CRM Deal"))

	def test_open_deal_wins_over_newer_terminal(self):
		open_deal = self._deal("Open", modified=add_days(now_datetime(), -3))
		self._deal("Won")
		self.assertEqual(resolve_inbound_reference(self.phone), (open_deal, "CRM Deal"))

	def test_recent_terminal_within_grace(self):
		won = self._deal("Won", modified=add_days(now_datetime(), -(POST_SALE_GRACE_DAYS - 2)))
		self.assertEqual(resolve_inbound_reference(self.phone), (won, "CRM Deal"))

	def test_old_terminal_is_orphan(self):
		self._deal("Won", modified=add_days(now_datetime(), -(POST_SALE_GRACE_DAYS + 30)))
		self.assertEqual(resolve_inbound_reference(self.phone), (None, None))

	def test_unconverted_lead_is_the_fallback(self):
		lead = frappe.get_doc(
			{"doctype": "CRM Lead", "first_name": "Inbound lead", "mobile_no": "+5215559990077"}
		)
		lead.flags.ignore_permissions = True
		lead.insert()
		self.assertEqual(resolve_inbound_reference("+5215559990077"), (lead.name, "CRM Lead"))

	def test_mx_prefix_variant_resolves_by_trailing_digits(self):
		contact = frappe.get_doc(
			{
				"doctype": "Contact",
				"first_name": "Inbound MX Prefix Test",
				"phone_nos": [{"phone": "+52 5559990089", "is_primary_mobile_no": 1}],
			}
		)
		contact.flags.ignore_permissions = True
		contact.insert()
		deal = frappe.get_doc(
			{
				"doctype": "CRM Deal",
				"status": _status("Open"),
				"contacts": [{"contact": contact.name, "is_primary": 1}],
			}
		)
		deal.flags.ignore_permissions = True
		deal.insert()
		self.assertEqual(resolve_inbound_reference("5215559990089"), (deal.name, "CRM Deal"))

	def test_unknown_number_is_orphan(self):
		self.assertEqual(resolve_inbound_reference("+5215550000001"), (None, None))


class TestWhatsAppTemplatePolicy(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		self.point = "template_policy_" + uuid4().hex
		frappe.db.savepoint(self.point)
		self.addCleanup(lambda: frappe.db.rollback(save_point=self.point))
		self.enterContext(
			patch("requests.sessions.Session.request", side_effect=AssertionError("No provider transport"))
		)
		# Double only the provider boundary. Parent and button children are saved
		# by the native template controller, including naming/link validation.
		self.provider = self.enterContext(
			patch("frappe_whatsapp.transport.api", return_value={"id": "fixture", "status": "APPROVED"})
		)
		self.account = frappe.get_doc(
			{
				"doctype": "WhatsApp Account",
				"account_name": "policy-account-" + uuid4().hex[:12],
				"mode": "Demo",
				"token": "fixture-only-token",
				"url": "https://provider.example.invalid",
				"version": "v23.0",
				"business_id": "12345",
			}
		).insert()
		self.name = "policy_" + uuid4().hex[:12]
		self.row = (
			frappe.get_doc(
				{
					"doctype": "WhatsApp Templates",
					"template_name": self.name,
					"actual_name": self.name,
					"language": "en",
					"template": "Synthetic policy fixture",
					"category": "UTILITY",
					"whatsapp_account": self.account.name,
					"buttons": [],
				}
			)
			.insert()
			.reload()
		)
		self.assertEqual(self.row.status, "APPROVED")
		self.assertTrue(self.provider.called)
		self.payload = {
			"type": "template",
			"template": {
				"name": self.name,
				"language": {"code": self.row.language_code},
				"components": [],
			},
		}

	def reason(self):
		intent = frappe._dict(payload=json.dumps(self.payload), peer_id="525550001234")
		return policy.whatsapp_template_reason(intent, self.account)

	def test_approved_account_and_language_required_on_every_check(self):
		self.assertIsNone(self.reason())
		for values in ({"status": "PAUSED"}, {"whatsapp_account": "different"}, {"language_code": "en_US"}):
			with self.subTest(values=values):
				old = {field: self.row.get(field) for field in values}
				frappe.db.set_value(self.row.doctype, self.row.name, values)
				self.assertEqual(self.reason(), "template_unavailable")
				frappe.db.set_value(self.row.doctype, self.row.name, old)

	def test_static_catalog_and_dynamic_multi_product_templates_cannot_skip_catalog_checks(self):
		for button_type in ("Catalog", "Multi-Product Message"):
			self.row.set("buttons", [{"button_type": button_type, "button_label": "Browse"}])
			self.row.save()
			self.assertEqual(self.reason(), "catalog_template_not_ready")
		self.row.set("buttons", [{"button_type": "Quick Reply", "button_label": "Confirm"}])
		self.row.save()
		self.assertIsNone(self.reason())
		for component in (
			{"type": "button", "sub_type": "mpm", "parameters": []},
			{
				"type": "button",
				"sub_type": "url",
				"parameters": [{"type": "action", "action": {"sections": []}}],
			},
		):
			self.payload["template"]["components"] = [component]
			self.assertEqual(self.reason(), "catalog_template_not_ready")

	def test_marketing_requires_one_installed_consent_owner_and_literal_true(self):
		frappe.db.set_value(self.row.doctype, self.row.name, "category", "MARKETING")
		original_hooks = frappe.get_hooks

		def hooks(paths):
			return lambda key, *args, **kwargs: (
				paths if key == "crm_whatsapp_marketing_consent" else original_hooks(key, *args, **kwargs)
			)

		with patch.object(frappe, "get_hooks", side_effect=hooks([])):
			self.assertEqual(self.reason(), "marketing_consent_unverified")
		with patch.object(frappe, "get_hooks", side_effect=hooks(["app.consent"])):
			for value in (False, None, "yes", {"allowed": True}):
				with patch(
					"crm.api.outbox._adapter_module", return_value=SimpleNamespace(check=lambda peer: value)
				):
					self.assertEqual(self.reason(), "marketing_consent_unverified")
			with patch(
				"crm.api.outbox._adapter_module", return_value=SimpleNamespace(check=lambda peer: True)
			):
				self.assertIsNone(self.reason())

	def test_catalog_button_is_bound_to_its_native_template_parent(self):
		other = frappe.copy_doc(self.row)
		other.template_name = "other_" + uuid4().hex[:12]
		other.set("buttons", [{"button_type": "Catalog", "button_label": "Browse"}])
		other.insert()
		self.assertIsNone(self.reason())
		self.payload["template"]["name"] = other.actual_name
		self.assertEqual(self.reason(), "catalog_template_not_ready")

	def test_plain_text_still_requires_customer_window(self):
		self.payload = {"type": "text", "text": {"body": "Test"}}
		self.assertIsNone(self.reason())
		self.assertTrue(policy.requires_window(frappe._dict(payload=json.dumps(self.payload))))
