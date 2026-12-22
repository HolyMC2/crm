"""The shop's line when nobody can answer, and ringing the whole team (site)."""

import importlib.util
import json
import re
import sys
import types
import unittest
from datetime import date, datetime, timedelta
from pathlib import Path
from unittest.mock import MagicMock, patch
from uuid import uuid4

import frappe
from frappe.custom.doctype.property_setter.property_setter import make_property_setter
from frappe.tests import IntegrationTestCase
from frappe.utils import add_to_date, getdate, now_datetime
from twilio.base.exceptions import TwilioRestException
from twilio.request_validator import RequestValidator
from werkzeug.datastructures import MultiDict
from werkzeug.test import EnvironBuilder
from werkzeug.wrappers import Request

from crm import call_entry, call_rule, call_team, calls_answer, calls_board, calls_sla, metas
from crm.integrations import api as integrations_api
from crm.integrations.twilio import api, twilio_handler, twiml
from crm.integrations.twilio.provider import TwilioProvider
from crm.integrations.twilio.verification import request_is_authentic
from crm.telephony import call_log, line, reach, registry
from crm.telephony.answer import BROWSER, PHONE, SOFTPHONE, Ring, Target
from crm.telephony.provider import Provider
from crm.tests.shop_region import shop_in

SHOP = "+526690000001"

CUSTOMER = "+526691112233"

RULES = {
	"call_after_hours": 1,
	"call_after_hours_message": "Estamos cerrados.",
	"call_voicemail": 1,
	"call_voicemail_prompt": "Deja tu recado.",
	"call_ring_seconds": 25,
}


def fake_twilio(sip_domain=""):
	twilio = MagicMock()
	twilio.settings = frappe._dict(
		enable_sip_phone=1 if sip_domain else 0, sip_domain=sip_domain, record_calls=0
	)
	twilio.safe_identity = twilio_handler.Twilio.safe_identity
	twilio.get_recording_status_callback_url.return_value = "https://shop.example/rec"
	twilio.get_message_done_url.return_value = "https://shop.example/done"
	twilio.get_dial_outcome_url.return_value = "https://shop.example/outcome"
	twilio.get_update_call_status_callback_url.return_value = "https://shop.example/status"
	twilio.get_recording_status_callback_url.return_value = "https://shop.example/rec"
	return twilio


def twilio_answers(call_id=None) -> str:
	"""The TwiML a call to the shop gets."""
	steps = line.incoming(TwilioProvider(), caller=CUSTOMER, number=SHOP, call_id=call_id)
	return twiml.render(fake_twilio(), steps).to_xml()


class TestAnswerRules(unittest.TestCase):
	def test_policy_needs_a_message_and_clamps_the_ring(self):
		self.assertTrue(calls_answer.policy(frappe._dict(RULES))["after_hours"])
		self.assertFalse(
			calls_answer.policy(frappe._dict(RULES, call_after_hours_message=" "))["after_hours"]
		)
		self.assertEqual(calls_answer.policy(frappe._dict(call_ring_seconds=2))["ring_seconds"], 5)
		self.assertEqual(calls_answer.policy(frappe._dict(call_ring_seconds=300))["ring_seconds"], 60)
		self.assertEqual(calls_answer.policy(frappe._dict())["ring_seconds"], 25)

	def test_speech_language_from_language_and_country(self):
		self.assertEqual(calls_answer.speech_language("es", "mx"), "es-MX")
		self.assertEqual(calls_answer.speech_language("es-MX", "us"), "es-MX")
		self.assertEqual(calls_answer.speech_language("pt_BR", ""), "pt-BR")
		self.assertEqual(calls_answer.speech_language("", "mx"), "")

	def test_closed_says_the_message_then_takes_a_message(self):
		steps = calls_answer.unanswered(
			calls_answer.policy(frappe._dict(RULES)), closed=True, language="es-MX"
		)
		xml = twiml.render(fake_twilio(), steps).to_xml()
		say = xml[xml.index("<Say") : xml.index("</Say>")]
		self.assertIn('language="es-MX"', say)
		self.assertIn('voice="Polly.Mia-Neural"', say)
		self.assertTrue(say.endswith(">Estamos cerrados."))
		self.assertIn("Deja tu recado.</Say><Record", xml)
		self.assertIn('action="https://shop.example/done"', xml)
		self.assertIn('recordingStatusCallback="https://shop.example/rec"', xml)
		self.assertTrue(xml.endswith("<Hangup /></Response>"))

	def test_no_messages_allowed_just_ends(self):
		steps = calls_answer.unanswered(
			calls_answer.policy(frappe._dict(RULES, call_voicemail=0)), closed=False, language=""
		)
		xml = twiml.render(fake_twilio(), steps).to_xml()
		self.assertNotIn("<Say", xml)
		self.assertNotIn("<Record", xml)


class TestRingTheTeam(unittest.TestCase):
	def test_every_person_on_the_number_rings_at_once(self):
		owners = {
			"tere@example.com": {"call_receiving_device": "Computer"},
			"jenni@example.com": {"call_receiving_device": "Phone", "agent_mobile": "+526695550000"},
			"marco@example.com": {"call_receiving_device": "SIP Phone", "sip_username": "marco"},
			"nadie@example.com": {"call_receiving_device": "Computer"},
		}
		signed_in = ["tere@example.com", "marco@example.com"]
		with (
			patch.object(reach, "signed_in", return_value=set(signed_in)),
			patch.object(TwilioProvider, "softphones", return_value=True),
		):
			by_user = reach.targets(TwilioProvider(), owners)
		self.assertEqual(
			by_user,
			{
				"tere@example.com": [Target(BROWSER, "tere@example.com")],
				"jenni@example.com": [Target(PHONE, "+526695550000")],
				"marco@example.com": [Target(SOFTPHONE, "marco"), Target(BROWSER, "marco@example.com")],
				"nadie@example.com": [],
			},
		)
		targets = tuple(target for found in by_user.values() for target in found)
		ring = Ring(targets, caller=CUSTOMER, seconds=25)
		xml = twiml.render(fake_twilio("shop.sip.twilio.com"), [ring]).to_xml()
		self.assertEqual(
			re.findall(r"<(Client|Number|Sip)[^>]*>([^<]+)</", xml),
			[
				("Client", "tere(at)example.com"),
				("Number", "+526695550000"),
				("Sip", "sip:marco@shop.sip.twilio.com"),
				("Client", "marco(at)example.com"),
			],
		)

	def _process(self, *, closed, owners, rules=RULES):
		with (
			patch.object(line, "settings", return_value=frappe._dict(rules)),
			patch.object(line, "is_closed", return_value=closed),
			patch.object(reach, "owners", return_value=owners),
			patch.object(reach, "signed_in", return_value=set(owners)),
			patch.object(call_log, "mark_unanswered") as mark,
			patch.object(call_rule, "staff", return_value=None),
			patch.object(calls_answer, "site_language", return_value="es-MX"),
		):
			xml = twilio_answers("CAfictional")
		return xml, mark

	def test_closed_rings_nobody(self):
		xml, mark = self._process(
			closed=True, owners={"tere@example.com": {"call_receiving_device": "Computer"}}
		)
		self.assertIn("Estamos cerrados.", xml)
		self.assertNotIn("<Dial", xml)
		mark.assert_called_once_with("CAfictional", "closed", after_hours=True)

	def test_closed_without_the_switch_still_rings(self):
		xml, mark = self._process(
			closed=True,
			owners={"tere@example.com": {"call_receiving_device": "Computer"}},
			rules=dict(RULES, call_after_hours=0),
		)
		self.assertIn("<Dial", xml)
		mark.assert_not_called()

	def test_open_rings_with_the_ring_time_and_asks_what_next(self):
		xml, _mark = self._process(
			closed=False,
			owners={
				"tere@example.com": {"call_receiving_device": "Computer"},
				"jenni@example.com": {"call_receiving_device": "Computer"},
			},
		)
		self.assertIn('action="https://shop.example/outcome"', xml)
		self.assertIn('timeout="25"', xml)
		self.assertEqual(xml.count("<Client"), 2)

	def test_nobody_to_ring_goes_straight_to_the_message(self):
		xml, mark = self._process(closed=False, owners={})
		self.assertIn("Deja tu recado.", xml)
		mark.assert_called_once_with("CAfictional", "no-answer")


class TestCallLogOutcome(unittest.TestCase):
	def setUp(self):
		self.addCleanup(frappe.db.rollback)
		self.sid = "CAfictionaltest" + frappe.generate_hash(length=8)
		frappe.get_doc(
			{
				"doctype": "CRM Call Log",
				"id": self.sid,
				"name": self.sid,
				"type": "Incoming",
				"status": "Ringing",
				"from": CUSTOMER,
				"to": SHOP,
				"telephony_medium": "Twilio",
				"start_time": datetime(2026, 11, 26, 21, 0),
			}
		).insert(ignore_permissions=True)
		self.enterContext(patch.object(frappe.db, "commit"))

	def test_nobody_answered_stays_missed_after_a_message(self):
		call_log.mark_unanswered(self.sid, "no-answer")
		details = MagicMock(status="completed", duration=48, start_time=None, end_time=None)
		api._save_call_details(self.sid, details)
		log = frappe.get_doc("CRM Call Log", self.sid)
		self.assertEqual((log.status, log.dial_outcome), ("No Answer", "no-answer"))

	def test_closed_marks_after_hours(self):
		call_log.mark_unanswered(self.sid, "closed", after_hours=True)
		self.assertEqual(
			frappe.db.get_value("CRM Call Log", self.sid, ["status", "after_hours"]), ("No Answer", 1)
		)

	def test_whoever_answers_becomes_the_receiver_and_the_other_legs_are_ignored(self):
		user = frappe.db.get_value(
			"User", {"enabled": 1, "user_type": "System User", "name": ["!=", "Administrator"]}
		)
		answered = twilio_handler.agent_for_leg("client:" + twilio_handler.Twilio.safe_identity(user))
		call_log.note_answer(self.sid, "CAleg1", answered)
		self.assertEqual(
			frappe.db.get_value("CRM Call Log", self.sid, ["answered_leg", "receiver"]), ("CAleg1", user)
		)
		self.assertTrue(call_log.lost_the_race(self.sid, "CAleg2", "canceled"))
		self.assertFalse(call_log.lost_the_race(self.sid, "CAleg1", "completed"))

	def test_dial_outcome_answered_hangs_up_and_no_answer_takes_a_message(self):
		with (
			patch.object(api, "validate_twilio_request", return_value=fake_twilio()),
			patch.object(line, "settings", return_value=frappe._dict(RULES)),
			patch.object(calls_answer, "site_language", return_value="es-MX"),
		):
			done = api.twilio_dial_outcome(CallSid=self.sid, DialCallStatus="completed")
			self.assertNotIn(b"<Record", done.get_data())
			missed = api.twilio_dial_outcome(CallSid=self.sid, DialCallStatus="no-answer")
		self.assertIn(b"<Record", missed.get_data())
		self.assertNotIn(b"Estamos cerrados", missed.get_data())
		self.assertEqual(frappe.db.get_value("CRM Call Log", self.sid, "status"), "No Answer")


SELLER = "turno-vende@example.com"

LISTED = "turno-lista@example.com"

OWNER = "turno-dueno@example.com"


def user(email, roles=("Sales User",)):
	if not frappe.db.exists("User", email):
		frappe.get_doc(
			{
				"doctype": "User",
				"email": email,
				"first_name": email.split("@")[0].replace("-", " ").title(),
				"send_welcome_email": 0,
				"user_type": "System User",
				"roles": [{"role": r} for r in roles],
			}
		).insert(ignore_permissions=True)
	return email


def staff(at_work=(), kept=True, team=None):
	team = team if team is not None else {SELLER: "Ventas", LISTED: "Ventas", OWNER: ""}
	return {
		"kept": kept,
		"team": [{"user": u, "area": a, "area_label": a} for u, a in team.items()],
		"at_work": [{"user": u, "shift": "9–15", "checked_in": "9:02"} for u in at_work],
	}


class TestRingOnShift(unittest.TestCase):
	def setUp(self):
		self.addCleanup(frappe.db.rollback)
		self.enterContext(patch.object(frappe.db, "commit"))
		for email in (SELLER, LISTED, OWNER):
			user(email)
		self.sid = "CAturno" + frappe.generate_hash(length=8)
		frappe.get_doc(
			{
				"doctype": "CRM Call Log",
				"id": self.sid,
				"name": self.sid,
				"type": "Incoming",
				"status": "Ringing",
				"from": CUSTOMER,
				"to": SHOP,
				"telephony_medium": "Twilio",
				"start_time": datetime(2026, 11, 27, 11, 0),
			}
		).insert(ignore_permissions=True)
		self.owners = {
			LISTED: {"name": LISTED, "call_receiving_device": "Computer"},
			OWNER: {
				"name": OWNER,
				"call_receiving_device": "Phone",
				"agent_mobile": "+526695550000",
				"ring_always": 1,
			},
		}

	def process(self, rules, at_work=(), kept=True, signed_in=(SELLER, LISTED, OWNER)):
		with (
			patch.object(line, "settings", return_value=frappe._dict(rules)),
			patch.object(line, "is_closed", return_value=False),
			patch.object(reach, "owners", return_value=self.owners),
			patch.object(reach, "signed_in", return_value=set(signed_in)),
			patch.object(call_rule, "staff", return_value=staff(at_work, kept)),
			patch.object(calls_answer, "site_language", return_value="es-MX"),
		):
			xml = twilio_answers(self.sid)
		log = json.loads(frappe.db.get_value("CRM Call Log", self.sid, "ring_log") or "null")
		return xml, log

	def test_rings_the_seller_at_work_who_never_chose_a_device_and_the_always_person(self):
		xml, log = self.process(dict(RULES, call_ring_rule="shift"), at_work=(SELLER,))
		self.assertIn(twilio_handler.Twilio.safe_identity(SELLER), xml)
		self.assertIn("+526695550000", xml)
		self.assertNotIn(twilio_handler.Twilio.safe_identity(LISTED), xml)
		self.assertEqual(log["mode"], "shift")
		self.assertEqual(log["on_shift"], [SELLER])
		self.assertEqual(log["rang"], [SELLER, OWNER])

	def test_a_seller_without_muelle_open_is_noted_as_not_reached(self):
		_xml, log = self.process(dict(RULES, call_ring_rule="shift"), at_work=(SELLER,), signed_in=(LISTED,))
		self.assertEqual(log["rang"], [OWNER])
		self.assertEqual(log["unreached"], [SELLER])

	def test_nobody_at_work_rings_the_list(self):
		xml, log = self.process(dict(RULES, call_ring_rule="shift"), at_work=())
		self.assertIn(twilio_handler.Twilio.safe_identity(LISTED), xml)
		self.assertEqual((log["mode"], log["because"]), ("fallback", "nobody"))

	def test_message_fallback_rings_only_the_always_person(self):
		xml, log = self.process(dict(RULES, call_ring_rule="shift", call_ring_fallback="message"), at_work=())
		self.assertNotIn(twilio_handler.Twilio.safe_identity(LISTED), xml)
		self.assertEqual(log["rang"], [OWNER])

	def test_an_area_off_the_line_falls_back(self):
		_xml, log = self.process(
			dict(RULES, call_ring_rule="shift", call_ring_skip_areas='["Ventas"]'), at_work=(SELLER,)
		)
		self.assertEqual(log["because"], "nobody")

	def test_no_shifts_kept_rings_the_list(self):
		_xml, log = self.process(dict(RULES, call_ring_rule=""), at_work=(SELLER,), kept=False)
		self.assertEqual(log["mode"], "list")
		self.assertEqual(log["rang"], [LISTED, OWNER])

	def test_empty_rule_on_a_shop_with_shifts_rings_the_shift(self):
		_xml, log = self.process(dict(RULES, call_ring_rule=""), at_work=(SELLER,))
		self.assertEqual(log["mode"], "shift")

	def test_the_list_rule_ignores_shifts(self):
		_xml, log = self.process(dict(RULES, call_ring_rule="list"), at_work=(SELLER,))
		self.assertEqual(log["rang"], [LISTED, OWNER])

	def test_the_board_names_who_was_on_shift_and_rang(self):
		self.process(dict(RULES, call_ring_rule="shift"), at_work=(SELLER,))
		call_log.mark_unanswered(self.sid, "no-answer")
		with patch.object(calls_board, "site_hours", return_value=calls_board.Hours()):
			out = calls_board.board(7, datetime(2026, 11, 27, 12, 0))
		ring = out["items"][self.sid]["ring"]
		self.assertEqual(ring["on_shift"], ["Turno"])
		self.assertEqual(len(ring["rang"]), 2)


class PaperProvider(Provider):
	"""A provider another app would add: its own medium, stored on the field of a known one."""

	key = "paper"
	medium = "Paper"
	number_field = "exotel_number"
	rings_team = True
	on = True

	def enabled(self):
		return self.on

	def account_numbers(self):
		return [SHOP]

	def recording_auth(self):
		return ("paper-user", "paper-pass")


class TestAnotherProvider(unittest.TestCase):
	def setUp(self):
		self.addCleanup(frappe.db.rollback)
		self.enterContext(patch.object(frappe.db, "commit"))
		self.enterContext(
			patch.object(registry, "providers", return_value=[TwilioProvider(), PaperProvider()])
		)
		self.enterContext(patch.object(TwilioProvider, "enabled", return_value=False))
		# An app that adds a provider also adds it to the choices of a person's default medium.
		self.addCleanup(frappe.clear_cache, doctype="CRM Telephony Agent")
		make_property_setter(
			"CRM Telephony Agent", "default_medium", "options", "\nTwilio\nExotel\nPaper", "Text"
		)
		user(SELLER)
		frappe.db.delete("CRM Telephony Agent")

	def test_the_line_is_the_provider_that_is_on(self):
		self.assertEqual(registry.line().key, "paper")
		with patch.object(PaperProvider, "on", False):
			self.assertEqual(registry.line().key, "twilio")

	def test_a_manager_puts_people_on_its_number_and_the_call_rings_them(self):
		with patch.object(frappe, "get_roles", return_value=["Sales Manager"]):
			out = call_team.save(SELLER, 1)
		self.assertEqual(out["numbers"], [SHOP])
		self.assertTrue(out["enabled"])
		agent = frappe.db.get_value(
			"CRM Telephony Agent", SELLER, ["exotel_number", "twilio_number", "default_medium"]
		)
		self.assertEqual(agent[0], SHOP)
		self.assertFalse(agent[1])
		with (
			patch.object(line, "settings", return_value=frappe._dict(RULES, call_ring_rule="list")),
			patch.object(line, "is_closed", return_value=False),
			patch.object(reach, "signed_in", return_value={SELLER}),
			patch.object(calls_answer, "site_language", return_value="es-MX"),
		):
			steps = line.incoming(PaperProvider(), caller=CUSTOMER, number=SHOP, call_id=None)
		self.assertEqual(steps, [Ring((Target(BROWSER, SELLER),), caller=CUSTOMER, seconds=25)])

	def test_the_spa_and_the_recordings_know_it(self):
		out = integrations_api.is_call_integration_enabled()
		self.assertEqual(out["integrations"], {"twilio": False, "paper": True})
		self.assertEqual(integrations_api._get_recording_credentials("Paper"), ("paper-user", "paper-pass"))
		self.assertIsNone(integrations_api._get_recording_credentials("Manual"))


class TestIncomingOnlyToken(unittest.TestCase):
	def setUp(self):
		self.addCleanup(frappe.db.rollback)
		self.addCleanup(frappe.set_user, frappe.session.user)
		user(SELLER)

	def test_a_seller_off_the_number_gets_an_incoming_token_and_receives_calls(self):
		twilio = MagicMock()
		twilio.generate_voice_access_token.return_value = b"token"
		with (
			patch.object(twilio_handler.Twilio, "connect", return_value=twilio),
			patch.object(call_rule, "may_ring", return_value=True),
		):
			frappe.set_user(SELLER)
			out = api.generate_access_token()
			self.assertTrue(integrations_api.receives_calls(SELLER))
		self.assertEqual(out, {"token": "token", "incoming_only": True})
		twilio.generate_voice_access_token.assert_called_once_with(identity=SELLER, incoming_only=True)

	def test_someone_the_line_never_rings_gets_no_token(self):
		twilio = MagicMock()
		with (
			patch.object(twilio_handler.Twilio, "connect", return_value=twilio),
			patch.object(call_rule, "may_ring", return_value=False),
		):
			frappe.set_user(SELLER)
			out = api.generate_access_token()
			self.assertFalse(integrations_api.receives_calls(SELLER))
		self.assertEqual(out["error"], "caller_phone_identity_missing")

	def test_may_ring_needs_the_shift_rule_a_sales_role_and_an_area_on_the_line(self):
		settings = frappe._dict(call_ring_rule="shift", call_ring_skip_areas="")
		with (
			patch("crm.inbox.settings", return_value=settings),
			patch.object(call_rule, "staff", return_value=staff()),
		):
			self.assertTrue(call_rule.may_ring(SELLER))
			self.assertFalse(call_rule.may_ring("Guest"))
			settings.call_ring_skip_areas = '["Ventas"]'
			self.assertFalse(call_rule.may_ring(SELLER))
			settings.call_ring_skip_areas = ""
			settings.call_ring_rule = "list"
			self.assertFalse(call_rule.may_ring(SELLER))


class TestRingNow(unittest.TestCase):
	def setUp(self):
		self.addCleanup(frappe.db.rollback)
		for email in (SELLER, LISTED):
			user(email)

	def test_the_settings_page_hears_who_rings_now_and_why(self):
		owners = {LISTED: {"name": LISTED, "call_receiving_device": "Computer"}}
		with (
			patch.object(frappe, "get_roles", return_value=["Sales Manager"]),
			patch.object(TwilioProvider, "shop_numbers", return_value=[SHOP]),
			patch.object(line, "settings", return_value=frappe._dict(RULES)),
			patch.object(line, "is_closed", return_value=False),
			patch.object(reach, "owners", return_value=owners),
			patch.object(reach, "signed_in", return_value={SELLER}),
			patch.object(call_rule, "staff", return_value=staff(at_work=(SELLER,))),
		):
			now = call_team.ring_now("shift", "list", "")
			unsaved = call_team.ring_now("list", "list", "")
		self.assertEqual(now["mode"], "shift")
		self.assertEqual(
			[(p["user"], p["kind"], p["shift"], p["reach"]) for p in now["people"]],
			[(SELLER, "shift", "9–15", "muelle")],
		)
		self.assertEqual([(p["user"], p["reach"]) for p in unsaved["people"]], [(LISTED, "muelle_off")])

	def test_only_managers_ask(self):
		with patch.object(frappe, "get_roles", return_value=["Sales User"]):
			with self.assertRaises(frappe.PermissionError):
				call_team.ring_now()


class TestRuleSettings(unittest.TestCase):
	def setUp(self):
		self.addCleanup(frappe.db.rollback)

	def test_message_fallback_needs_messages_on(self):
		doc = frappe.get_single("CRM Inbox Settings")
		doc.call_ring_rule = "shift"
		doc.call_ring_fallback = "message"
		doc.call_voicemail = 0
		with self.assertRaises(frappe.ValidationError):
			doc._validate_ring_rule()
		doc.call_voicemail = 1
		doc._validate_ring_rule()

	def test_areas_are_kept_as_a_sorted_list(self):
		doc = frappe.get_single("CRM Inbox Settings")
		doc.call_ring_skip_areas = '["Taller", "Caja", 3]'
		doc.call_ring_fallback = "list"
		doc._validate_ring_rule()
		self.assertEqual(json.loads(doc.call_ring_skip_areas), ["Caja", "Taller"])


if "frappe" not in sys.modules:
	stub = types.ModuleType("frappe")
	utils = types.ModuleType("frappe.utils")
	utils.cint = lambda v: int(v or 0)
	stub.utils = utils
	sys.modules["frappe"] = stub
	sys.modules["frappe.utils"] = utils

HERE = Path(__file__).resolve().parents[1]


def _load(name, filename):
	if name in sys.modules and getattr(sys.modules[name], "__file__", None):
		return sys.modules[name]
	spec = importlib.util.spec_from_file_location(name, HERE / filename)
	module = importlib.util.module_from_spec(spec)
	sys.modules[name] = module
	spec.loader.exec_module(module)
	return module


sys.modules.setdefault("crm", types.ModuleType("crm"))

R = _load("crm.call_rule", "call_rule.py")

JENNI, TERE, MARCO, BRANDON, JESS = (
	"jenni@example.com",
	"tere@example.com",
	"owner@example.com",
	"tecnico@example.com",
	"caja@example.com",
)

TEAM = {JENNI: "Ventas", TERE: "Ventas", MARCO: "", BRANDON: "Taller", JESS: "Caja"}

SELLERS = {JENNI, TERE, MARCO, BRANDON, JESS}


def pick(*, rule="shift", fallback="list", listed=(JENNI, TERE, MARCO), always=(), at_work=(), **kw):
	args = {
		"rule": rule,
		"fallback": fallback,
		"listed": list(listed),
		"always": set(always),
		"team": TEAM,
		"at_work": [{"user": u, "shift": "9–15", "checked_in": ""} for u in at_work],
		"sellers": SELLERS,
		"kept": True,
		"skip_areas": set(),
	}
	args.update(kw)
	return R.choose(**args)


class TestRule(unittest.TestCase):
	def test_list_rings_everyone_on_the_number(self):
		out = pick(rule="list", at_work=(JENNI,))
		self.assertEqual(out["ring"], [JENNI, TERE, MARCO])
		self.assertEqual((out["mode"], out["on_shift"]), ("list", []))

	def test_shift_rings_who_is_at_work_and_sells(self):
		out = pick(at_work=(TERE,))
		self.assertEqual(out["ring"], [TERE])
		self.assertEqual(out["mode"], "shift")
		self.assertEqual(out["why"][TERE], {"kind": "shift", "shift": "9–15", "checked_in": ""})

	def test_the_next_call_follows_the_shift_change(self):
		self.assertEqual(pick(at_work=(JENNI,))["ring"], [JENNI])
		self.assertEqual(pick(at_work=(TERE,))["ring"], [TERE])

	def test_someone_at_work_who_is_not_on_the_number_rings_too(self):
		out = pick(listed=(MARCO,), at_work=(JESS,))
		self.assertEqual(out["ring"], [JESS])

	def test_always_ring_people_join_the_shift(self):
		out = pick(at_work=(JENNI,), always=(MARCO,))
		self.assertEqual(out["ring"], [JENNI, MARCO])
		self.assertEqual(out["why"][MARCO]["kind"], "always")
		self.assertEqual(out["on_shift"], [JENNI])

	def test_an_always_ring_person_on_shift_counts_once(self):
		out = pick(at_work=(MARCO,), always=(MARCO,))
		self.assertEqual(out["ring"], [MARCO])
		self.assertEqual(out["why"][MARCO]["kind"], "shift")

	def test_an_area_off_the_line_does_not_ring(self):
		out = pick(at_work=(BRANDON, TERE), skip_areas={"Taller"})
		self.assertEqual(out["ring"], [TERE])

	def test_people_without_a_sales_role_do_not_ring(self):
		out = pick(at_work=(BRANDON,), sellers=SELLERS - {BRANDON})
		self.assertEqual(out["mode"], "fallback")
		self.assertEqual(out["because"], "nobody")

	def test_people_outside_the_shop_do_not_ring(self):
		out = pick(at_work=("visita@example.com",), sellers=SELLERS | {"visita@example.com"})
		self.assertEqual(out["mode"], "fallback")

	def test_nobody_at_work_falls_back_to_the_list(self):
		out = pick(at_work=(), always=(MARCO,))
		self.assertEqual((out["mode"], out["because"]), ("fallback", "nobody"))
		self.assertEqual(out["ring"], [JENNI, TERE, MARCO])
		self.assertEqual(out["why"][MARCO]["kind"], "always")
		self.assertEqual(out["why"][JENNI]["kind"], "list")

	def test_message_fallback_rings_only_the_always_people(self):
		out = pick(at_work=(), always=(MARCO,), fallback="message")
		self.assertEqual(out["ring"], [MARCO])
		self.assertEqual(pick(at_work=(), fallback="message")["ring"], [])

	def test_a_shop_without_shifts_falls_back(self):
		out = pick(at_work=(JENNI,), kept=False)
		self.assertEqual((out["mode"], out["because"]), ("fallback", "no_shifts"))
		self.assertEqual(out["ring"], [JENNI, TERE, MARCO])

	def test_default_rule_follows_whether_the_shop_keeps_shifts(self):
		self.assertEqual(R.rule_of("", True), "shift")
		self.assertEqual(R.rule_of("", False), "list")
		self.assertEqual(R.rule_of("list", True), "list")
		self.assertEqual(R.rule_of("shift", False), "shift")
		self.assertEqual(R.fallback_of("nope"), "list")

	def test_areas_and_the_log(self):
		self.assertEqual(R.areas_of('["Taller", 3]'), {"Taller"})
		self.assertEqual(R.areas_of("not json"), set())
		self.assertEqual(R.areas_of(""), set())
		plan = pick(at_work=(JENNI, TERE), always=(MARCO,))
		entry = R.log_entry(plan, {JENNI, MARCO})
		self.assertEqual(entry["on_shift"], [JENNI, TERE])
		self.assertEqual(entry["rang"], [JENNI, MARCO])
		self.assertEqual(entry["unreached"], [TERE])
		import json

		self.assertEqual(R.parse_log(json.dumps(entry))["rang"], [JENNI, MARCO])
		self.assertIsNone(R.parse_log("[]"))
		self.assertIsNone(R.parse_log(""))


SHOP_CALLS_BOARD = "+526690000001"

CUSTOMER_CALLS_BOARD = "+526697770001"


def log(kind, status, when, *, frm=CUSTOMER_CALLS_BOARD, to=SHOP_CALLS_BOARD, duration=0, **extra):
	sid = "CAboard" + frappe.generate_hash(length=10)
	frappe.get_doc(
		{
			"doctype": "CRM Call Log",
			"id": sid,
			"name": sid,
			"type": kind,
			"status": status,
			"from": frm,
			"to": to,
			"duration": duration,
			"telephony_medium": "Twilio",
			"start_time": when,
			**extra,
		}
	).insert(ignore_permissions=True)
	return sid


class TestCallsBoard(unittest.TestCase):
	def setUp(self):
		self.addCleanup(frappe.db.rollback)
		self.addCleanup(frappe.set_user, frappe.session.user)
		frappe.db.delete("CRM Call Log", {"name": ["like", "CAboard%"]})
		self.now = datetime.now().replace(microsecond=0)
		self.missed = log("Incoming", "No Answer", self.now - timedelta(hours=3))
		log(
			"Outgoing",
			"Completed",
			self.now - timedelta(hours=2, minutes=50),
			frm=SHOP_CALLS_BOARD,
			to=CUSTOMER_CALLS_BOARD,
			duration=40,
		)
		self.waiting = log(
			"Incoming", "No Answer", self.now - timedelta(hours=2), frm="+526697770002", after_hours=1
		)
		log("Incoming", "Completed", self.now - timedelta(hours=1), frm="+526697770003", duration=90)

	def _mine(self, out):
		return {k: v for k, v in out["items"].items() if k.startswith("CAboard")}

	def test_figures_over_the_log(self):
		with patch.object(calls_board, "site_hours", return_value=calls_board.Hours()):
			out = calls_board.board(7, self.now)
		items = self._mine(out)
		self.assertEqual(items[self.missed]["verdict"], "returned")
		self.assertEqual(items[self.missed]["minutes"], 10)
		self.assertEqual(
			items[self.waiting],
			{"verdict": "not_returned", "minutes": None, "closed": True, "message": False},
		)
		self.assertIn(self.waiting, out["waiting"])
		self.assertGreaterEqual(out["totals"]["missed_closed"], 1)

	def test_people_only_for_managers(self):
		with patch.object(calls_board, "site_hours", return_value=calls_board.Hours()):
			with patch.object(frappe, "get_roles", return_value=["Sales User"]):
				self.assertIsNone(calls_board.board(7, self.now)["people"])
			with patch.object(frappe, "get_roles", return_value=["Sales Manager"]):
				self.assertIsInstance(calls_board.board(7, self.now)["people"], list)


class TestCallTeam(unittest.TestCase):
	def setUp(self):
		self.addCleanup(frappe.db.rollback)
		self.user = frappe.db.get_value(
			"User", {"enabled": 1, "user_type": "System User", "name": ["not in", ["Administrator", "Guest"]]}
		)
		self.enterContext(patch.object(TwilioProvider, "shop_numbers", return_value=[SHOP_CALLS_BOARD]))

	def test_a_manager_puts_a_person_on_the_line(self):
		with patch.object(frappe, "get_roles", return_value=["Sales Manager"]):
			out = call_team.save(self.user, 1)
		self.assertEqual(
			frappe.db.get_value("CRM Telephony Agent", self.user, "twilio_number"), SHOP_CALLS_BOARD
		)
		self.assertIn(self.user, [p["user"] for p in out["people"]])
		with patch.object(frappe, "get_roles", return_value=["Sales Manager"]):
			call_team.save(self.user, 0)
		self.assertFalse(frappe.db.get_value("CRM Telephony Agent", self.user, "twilio_number"))

	def test_calls_to_a_phone_need_its_number(self):
		with patch.object(frappe, "get_roles", return_value=["Sales Manager"]):
			frappe.db.set_value("User", self.user, "mobile_no", "")
			if frappe.db.exists("CRM Telephony Agent", self.user):
				frappe.db.set_value("CRM Telephony Agent", self.user, "mobile_no", "")
			with self.assertRaises(frappe.ValidationError):
				call_team.save(self.user, 1, "Phone")
			call_team.save(self.user, 1, "Phone", "669 555 0000")
		self.assertEqual(
			frappe.db.get_value("CRM Telephony Agent", self.user, ["call_receiving_device", "mobile_no"]),
			("Phone", "669 555 0000"),
		)

	def test_only_managers_choose(self):
		with patch.object(frappe, "get_roles", return_value=["Sales User"]):
			with self.assertRaises(frappe.PermissionError):
				call_team.save(self.user, 1)
			with self.assertRaises(frappe.PermissionError):
				call_team.team()


if "frappe" not in sys.modules:
	stub_calls_board_pure = types.ModuleType("frappe")
	utils_calls_board_pure = types.ModuleType("frappe.utils")
	utils_calls_board_pure.cint = lambda v: int(v or 0)
	utils_calls_board_pure.get_datetime = (
		lambda v: v if isinstance(v, datetime) else datetime.fromisoformat(str(v))
	)
	utils_calls_board_pure.now_datetime = datetime.now
	stub_calls_board_pure.utils = utils_calls_board_pure
	sys.modules["frappe"] = stub_calls_board_pure
	sys.modules["frappe.utils"] = utils_calls_board_pure

HERE_CALLS_BOARD_PURE = Path(__file__).resolve().parents[1]


def _load_calls_board_pure(name, filename):
	"""The loaded module when there is one; else by path (the crm package's __init__ needs a site, this module's logic does not)."""
	if name in sys.modules:
		return sys.modules[name]
	spec = importlib.util.spec_from_file_location(name, HERE_CALLS_BOARD_PURE / filename)
	module = importlib.util.module_from_spec(spec)
	sys.modules[name] = module
	spec.loader.exec_module(module)
	return module


_load_calls_board_pure("crm.calls_sla", "calls_sla.py")

B = _load_calls_board_pure("crm.calls_board", "calls_board.py")

WEEK = [
	(d, "09:00:00", "20:00:00") for d in ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday")
]

HOURS = B.Hours([*WEEK, ("Sunday", "08:00:00", "14:00:00")])

CUSTOMER_CALLS_BOARD_PURE = "+52 669 111 2233"


def call(kind, status, when, frm=CUSTOMER_CALLS_BOARD_PURE, to="6690000000", duration=0, name=None, **extra):
	return {
		"name": name or f"{kind}-{when}",
		"type": kind,
		"status": status,
		"start_time": datetime.fromisoformat(when),
		"from": frm,
		"to": to,
		"duration": duration,
		**extra,
	}


def summary(rows, now="2026-11-28 12:20", goal=30, hours=HOURS):
	return B.summarize(
		rows,
		start=date(2026, 11, 22),
		end=date(2026, 11, 28),
		now=datetime.fromisoformat(now),
		goal_minutes=goal,
		hours=hours,
	)


class TestHours(unittest.TestCase):
	def test_open_and_closed_by_the_week(self):
		self.assertTrue(HOURS.is_open(datetime(2026, 11, 23, 9, 0)))  # Monday at opening
		self.assertFalse(HOURS.is_open(datetime(2026, 11, 23, 8, 45)))
		self.assertFalse(HOURS.is_open(datetime(2026, 11, 23, 20, 0)))  # closing time is closed
		self.assertTrue(HOURS.is_open(datetime(2026, 11, 22, 13, 59)))  # Sunday
		self.assertFalse(HOURS.is_open(datetime(2026, 11, 22, 16, 2)))

	def test_next_opening_skips_holidays(self):
		self.assertEqual(HOURS.next_open(datetime(2026, 11, 22, 16, 2)), datetime(2026, 11, 23, 9, 0))
		self.assertEqual(HOURS.next_open(datetime(2026, 11, 24, 3, 40)), datetime(2026, 11, 24, 9, 0))
		holiday = B.Hours([*WEEK], holidays=[date(2026, 11, 23)])
		self.assertEqual(holiday.next_open(datetime(2026, 11, 22, 16, 2)), datetime(2026, 11, 24, 9, 0))

	def test_hours_of_the_day_any_day_is_open(self):
		hours = HOURS.open_hours_of_day()
		self.assertTrue(hours[8])  # Sunday opens at 8
		self.assertTrue(hours[19])
		self.assertFalse(hours[20])
		self.assertFalse(hours[3])

	def test_no_rows_is_not_configured(self):
		self.assertFalse(B.Hours().configured)


class TestFollowUp(unittest.TestCase):
	def test_a_call_while_closed_is_due_after_the_next_opening(self):
		rows = [
			call("Incoming", "No Answer", "2026-11-22 16:02"),
			call(
				"Outgoing",
				"Completed",
				"2026-11-23 09:20",
				frm="6690000000",
				to=CUSTOMER_CALLS_BOARD_PURE,
				duration=60,
			),
		]
		out = summary(rows)
		self.assertEqual(
			out["items"][rows[0]["name"]],
			{"verdict": "returned", "minutes": 1038, "closed": True, "message": False},
		)
		self.assertEqual(out["totals"]["missed_closed"], 1)

	def test_the_customer_getting_through_counts_but_late_is_late(self):
		rows = [
			call("Incoming", "No Answer", "2026-11-25 11:49"),
			call("Incoming", "Completed", "2026-11-25 12:50", duration=53),
		]
		item = summary(rows)["items"][rows[0]["name"]]
		self.assertEqual((item["verdict"], item["minutes"], item["closed"]), ("late", 61, False))
		rows[1]["start_time"] = datetime(2026, 11, 25, 12, 0)
		self.assertEqual(summary(rows)["items"][rows[0]["name"]]["verdict"], "reached")

	def test_still_inside_the_goal_is_pending_and_past_it_not_returned(self):
		rows = [call("Incoming", "No Answer", "2026-11-28 12:07")]
		self.assertEqual(summary(rows)["items"][rows[0]["name"]]["verdict"], "pending")
		out = summary(rows, now="2026-11-28 13:00")
		self.assertEqual(out["items"][rows[0]["name"]]["verdict"], "not_returned")
		self.assertEqual(out["waiting"], [rows[0]["name"]])
		self.assertEqual(out["totals"]["waiting_numbers"], 1)

	def test_another_number_is_not_a_call_back(self):
		rows = [
			call("Incoming", "No Answer", "2026-11-26 13:50"),
			call("Outgoing", "Completed", "2026-11-26 13:52", to="6697778899", duration=30),
		]
		self.assertEqual(
			summary(rows, now="2026-11-27 10:00")["items"][rows[0]["name"]]["verdict"], "not_returned"
		)

	def test_a_stored_after_hours_mark_wins_without_hours(self):
		rows = [call("Incoming", "No Answer", "2026-11-26 13:50", after_hours=1, left_message=1)]
		out = summary(rows, now="2026-11-27 10:00", hours=B.Hours())
		self.assertTrue(out["items"][rows[0]["name"]]["closed"])
		self.assertTrue(out["items"][rows[0]["name"]]["message"])
		self.assertEqual(out["totals"]["messages"], 1)
		self.assertFalse(out["hours_configured"])
		self.assertIsNone(out["by_hour"][13]["open"])


class TestSummary(unittest.TestCase):
	def test_doco_like_week(self):
		rows = [
			call("Incoming", "No Answer", "2026-11-22 16:02", name="sun"),
			call("Incoming", "No Answer", "2026-11-23 08:45", name="mon-early"),
			call(
				"Incoming", "Completed", "2026-11-25 18:35", frm="6695550000", duration=171, receiver="tere"
			),
			call("Incoming", "No Answer", "2026-11-26 13:50", frm="6694440000", name="thu"),
			call("Outgoing", "Completed", "2026-11-26 13:52", to="6694440000", duration=64, caller="marco"),
			call("Incoming", "No Answer", "2026-11-28 12:07", frm="6693330000", name="sat"),
			call("Incoming", "No Answer", "2026-11-21 12:00", name="before-the-period"),
		]
		out = summary(rows)
		t = out["totals"]
		self.assertEqual((t["incoming"], t["answered"], t["missed"]), (5, 1, 4))
		self.assertEqual((t["missed_open"], t["missed_closed"]), (2, 2))
		self.assertEqual((t["incoming_open"], t["answered_open"]), (3, 1))
		self.assertEqual(t["pickup_pct"], 20)
		self.assertEqual(t["pickup_open_pct"], 33)
		self.assertEqual((t["returned"], t["pending"], t["not_returned"]), (1, 1, 2))
		self.assertEqual(t["on_time_pct"], 33)
		self.assertEqual((t["outgoing"], t["outgoing_completed"]), (1, 1))
		self.assertNotIn("before-the-period", out["items"])
		# the same customer twice: one number waiting, the newest call
		self.assertEqual(t["waiting_numbers"], 1)
		self.assertEqual(out["waiting"], ["mon-early"])
		self.assertEqual([w["start"] for w in out["weeks"]], ["2026-11-16", "2026-11-23"])
		self.assertEqual(out["weeks"][1], {"start": "2026-11-23", "incoming": 4, "answered": 1, "missed": 3})
		self.assertEqual(out["by_hour"][16], {"hour": 16, "answered": 0, "missed": 1, "open": True})
		self.assertEqual(out["by_hour"][8]["missed"], 1)


class TestLogByHand(IntegrationTestCase):
	"""«Registrar llamada»: the call named after its request, the shop's line, a retry that logs nothing new."""

	def setUp(self):
		self.addCleanup(frappe.db.rollback)
		frappe.set_user("Administrator")
		self.request = str(uuid4())
		self.number = "669" + str(uuid4().int)[:7]

	def _log(self, **kw):
		args = {
			"request_id": self.request,
			"direction": "Outgoing",
			"outcome": "Completed",
			"number": self.number,
			"duration": 200,
		}
		args.update(kw)
		return call_entry.log(**args)

	def test_logs_the_call_now_on_the_shop_line(self):
		with patch.object(call_entry, "shop_line", return_value=SHOP):
			row = self._log()
		doc = frappe.get_doc("CRM Call Log", self.request)
		self.assertEqual(row["name"], self.request)
		self.assertEqual(
			(doc.get("from"), doc.to, doc.type, doc.status), (SHOP, self.number, "Outgoing", "Completed")
		)
		self.assertEqual((doc.telephony_medium, doc.caller, doc.duration), ("Manual", "Administrator", 200))
		self.assertLess(abs((now_datetime() - doc.start_time).total_seconds() - 200), 60)

	def test_an_incoming_call_without_a_line_keeps_the_shop_side_blank(self):
		with patch.object(call_entry, "shop_line", return_value=""):
			self._log(direction="Incoming", outcome="No Answer")
		doc = frappe.get_doc("CRM Call Log", self.request)
		self.assertEqual((doc.get("from"), doc.to or "", doc.duration or 0), (self.number, "", 0))
		self.assertEqual(doc.receiver, "Administrator")

	def test_the_same_request_again_logs_nothing_new(self):
		first = self._log()
		again = self._log(number="6690000000")
		self.assertEqual(again["name"], first["name"])
		self.assertEqual(again["to"], first["to"])
		self.assertEqual(frappe.db.count("CRM Call Log", {"id": self.request}), 1)

	def test_another_persons_request_is_not_answered(self):
		self._log()
		seller = frappe.get_doc(
			{
				"doctype": "User",
				"email": f"vende-{uuid4().hex[:6]}@example.invalid",
				"first_name": "Vende",
				"send_welcome_email": 0,
				"roles": [{"role": "Sales User"}],
			}
		).insert(ignore_permissions=True)
		frappe.set_user(seller.name)
		self.addCleanup(frappe.set_user, "Administrator")
		with self.assertRaises(frappe.ValidationError):
			self._log()

	def test_a_name_in_place_of_the_number_is_refused(self):
		with self.assertRaises(frappe.ValidationError):
			self._log(number="ANA LOPEZ")
		with self.assertRaises(frappe.ValidationError):
			self._log(request_id="no")

	def test_half_a_reference_is_refused(self):
		with self.assertRaises(frappe.PermissionError):
			self._log(reference_doctype="CRM Deal")
		with self.assertRaises(frappe.PermissionError):
			self._log(reference_docname="D-0001")
		self.assertFalse(frappe.db.exists("CRM Call Log", self.request))

	def test_the_number_is_kept_as_digits(self):
		self._log(number="+52 (669) 111-2233")
		self.assertEqual(frappe.db.get_value("CRM Call Log", self.request, "to"), "+526691112233")

	def test_the_note_is_kept_on_the_call(self):
		self._log(note="Pidió precio de pantalla")
		note = frappe.db.get_value("CRM Call Log", self.request, "note")
		self.assertEqual(frappe.db.get_value("FCRM Note", note, "content"), "Pidió precio de pantalla")

	def test_the_picker_brings_a_contacts_phone(self):
		contact = frappe.get_doc(
			{"doctype": "Contact", "first_name": "Ana", "last_name": f"Llamada {uuid4().hex[:6]}"}
		)
		contact.append("phone_nos", {"phone": self.number, "is_primary_mobile_no": 1})
		contact.insert(ignore_permissions=True)
		[row] = call_entry.people(doctype="Contact", name=contact.name)
		self.assertEqual((row["label"], row["phone"]), (contact.full_name, self.number))
		self.assertEqual(call_entry.people(doctype="User", name="Administrator"), [])
		self.assertEqual(call_entry.people(q="a"), [])


SHOP_CALLS_SLA = "6691112233"


class TestCallsSla(IntegrationTestCase):
	def setUp(self):
		self.addCleanup(frappe.db.rollback)
		frappe.set_user("Administrator")
		self.tere = (
			frappe.get_doc(
				{
					"doctype": "User",
					"email": f"tere-{uuid4().hex[:6]}@example.invalid",
					"first_name": "Tere",
					"send_welcome_email": 0,
				}
			)
			.insert(ignore_permissions=True)
			.name
		)
		self.number = "669" + str(uuid4().int)[:7]

	def _log(self, kind, status, minutes_ago, duration=0, frm=None, to=None, receiver=None, caller=None):
		start = add_to_date(now_datetime(), minutes=-minutes_ago)
		return frappe.get_doc(
			{
				"doctype": "CRM Call Log",
				"id": uuid4().hex,
				"type": kind,
				"status": status,
				"start_time": start,
				"end_time": start + timedelta(seconds=duration),
				"duration": duration,
				"from": frm or SHOP_CALLS_SLA,
				"to": to or SHOP_CALLS_SLA,
				"receiver": receiver,
				"caller": caller,
				"telephony_medium": "Manual",
			}
		).insert(ignore_permissions=True)

	def test_pickup_and_returned_calls_per_person(self):
		self._log("Incoming", "Completed", 120, duration=60, frm=self.number, receiver=self.tere)
		self._log("Incoming", "No Answer", 100, frm=self.number, receiver=self.tere)
		self._log("Outgoing", "Completed", 90, duration=30, to=self.number, caller=self.tere)
		since, today = getdate(add_to_date(now_datetime(), hours=-3)), getdate()
		values = {i["key"]: i["values"] for i in metas.indicators() if i["key"].startswith("llamadas.")}
		picked = values["llamadas.contestadas"](since, today)[self.tere]
		self.assertEqual((picked["value"], picked["n"]), (50.0, 2))
		returned = values["llamadas.devueltas_a_tiempo"](since, today)[self.tere]
		self.assertEqual((returned["value"], returned["n"]), (100.0, 1))
		self.assertEqual(values["llamadas.hechas"](since, today)[self.tere]["value"], 1)

	def test_a_missed_call_nobody_returned_is_on_the_round_list(self):
		self._log("Incoming", "No Answer", 90, frm=self.number, receiver=self.tere)
		late = calls_sla.missed_open()
		self.assertIn(self.number[-7:], [calls_sla.digits(r["from"])[-7:] for r in late])


if "frappe" not in sys.modules:
	stub_calls_sla_pure = types.ModuleType("frappe")
	utils_calls_sla_pure = types.ModuleType("frappe.utils")
	utils_calls_sla_pure.cint = lambda v: int(v or 0)
	utils_calls_sla_pure.get_datetime = (
		lambda v: v if isinstance(v, datetime) else datetime.fromisoformat(str(v))
	)
	utils_calls_sla_pure.now_datetime = datetime.now
	stub_calls_sla_pure.utils = utils_calls_sla_pure
	sys.modules["frappe"] = stub_calls_sla_pure
	sys.modules["frappe.utils"] = utils_calls_sla_pure

# By path: the crm package's __init__ needs a site; this module's logic does not.
_spec = importlib.util.spec_from_file_location(
	"calls_sla", Path(__file__).resolve().parents[1] / "calls_sla.py"
)

C = importlib.util.module_from_spec(_spec)

_spec.loader.exec_module(C)

T = datetime(2026, 11, 26, 10, 0)


def call_calls_sla_pure(
	kind, status, minute, frm="+52 669 123 4567", to="6690000000", duration=0, receiver="tere", caller=None
):
	return {
		"type": kind,
		"status": status,
		"start_time": T.replace(minute=minute),
		"from": frm,
		"to": to,
		"duration": duration,
		"receiver": receiver,
		"caller": caller,
	}


class TestCalls(unittest.TestCase):
	def test_answered_and_missed(self):
		self.assertTrue(C.answered(call_calls_sla_pure("Incoming", "Completed", 0, duration=40)))
		self.assertTrue(C.missed(call_calls_sla_pure("Incoming", "No Answer", 0)))
		self.assertTrue(C.missed(call_calls_sla_pure("Incoming", "Completed", 0, duration=0)))
		self.assertFalse(C.missed(call_calls_sla_pure("Outgoing", "No Answer", 0)))

	def test_returned_in_time(self):
		missed = call_calls_sla_pure("Incoming", "No Answer", 0)
		back = call_calls_sla_pure("Outgoing", "Completed", 20, to="6691234567")
		self.assertTrue(C.judge(missed, [back], 30, T.replace(minute=59)))
		late = call_calls_sla_pure("Outgoing", "Completed", 45, to="526691234567")
		self.assertFalse(C.judge(missed, [late], 30, T.replace(minute=59)))
		self.assertIsNone(C.judge(missed, [], 30, T.replace(minute=10)))
		self.assertFalse(C.judge(missed, [], 30, T.replace(minute=40)))

	def test_tally_per_person(self):
		rows = [
			call_calls_sla_pure("Incoming", "Completed", 0, duration=30),
			call_calls_sla_pure("Incoming", "No Answer", 5),
			call_calls_sla_pure("Outgoing", "Completed", 10, to="6691234567", caller="tere", receiver=None),
		]
		out = C.tally(rows, T.replace(hour=23), 30, T.replace(minute=50))
		self.assertEqual(out["tere"]["incoming"], 2)
		self.assertEqual(out["tere"]["answered"], 1)
		self.assertEqual(out["tere"]["returned"], 1)
		self.assertEqual(out["tere"]["made"], 1)

	def test_one_late_row_per_number(self):
		rows = [
			call_calls_sla_pure("Incoming", "No Answer", 0),
			call_calls_sla_pure("Incoming", "Busy", 5),
			call_calls_sla_pure("Incoming", "No Answer", 6, frm="6697777777"),
		]
		late = C.late_missed(rows, 30, T.replace(minute=59))
		self.assertEqual(len(late), 2)


class TestDialledNumber(unittest.TestCase):
	"""A number dialled from a SIP phone becomes E.164 in the shop's country."""

	def test_a_national_number_takes_the_shops_country(self):
		for country, dialled, expected in (
			("Mexico", "sip:6691234567@shop.sip.twilio.com:5060", "+526691234567"),
			("Mexico", "5216691234567", "+526691234567"),
			("Mexico", "526691234567", "+526691234567"),
			("Colombia", "sip:3001234567@shop.sip.twilio.com", "+573001234567"),
			("Ecuador", "0991234567", "+593991234567"),
			("United States", "tel:2025550123", "+12025550123"),
			("Peru", "987654321", "+51987654321"),
		):
			with self.subTest(country=country, dialled=dialled), shop_in(country, "es"):
				self.assertEqual(api._normalize_e164(dialled), expected)

	def test_an_international_number_keeps_its_country(self):
		with shop_in("Colombia", "es"):
			self.assertEqual(api._normalize_e164("+34 612 345 678"), "+34612345678")
			self.assertEqual(api._normalize_e164("+526691234567"), "+526691234567")

	def test_a_site_without_a_country_does_not_make_the_number_mexican(self):
		with shop_in(None, "es"):
			self.assertEqual(api._normalize_e164("3001234567"), "+3001234567")


class TestTwilioRequestAuth(unittest.TestCase):
	def setUp(self):
		self.twilio = MagicMock(account_sid="ACfictional", application_sid="APfictional")
		self.twilio.settings.get_password.return_value = "fictional-ci-auth-token"
		self.enterContext(patch.object(api.Twilio, "connect", return_value=self.twilio))
		self.url = "https://crm.example.invalid/api/method/crm.integrations.twilio.api.sip_voice"
		self.enterContext(patch.object(api, "get_public_url", return_value=self.url))
		self.args = {
			"AccountSid": "ACfictional",
			"From": "sip:operator@example.invalid",
			"To": "+520000000000",
		}

	def request(self, signature=""):
		request = Request(
			EnvironBuilder(
				path="/api/method/crm.integrations.twilio.api.sip_voice",
				method="POST",
				data=self.args,
				headers={"X-Twilio-Signature": signature},
			).get_environ()
		)
		return patch.object(frappe.local, "request", request, create=True)

	def test_unsigned_matching_account_cannot_dial_or_create_call_log(self):
		with (
			self.request(),
			patch.object(api, "create_call_log") as log,
			patch.object(api.twiml, "dial_out") as dial,
		):
			with self.assertRaises(frappe.PermissionError):
				api.sip_voice(**self.args)
		log.assert_not_called()
		dial.assert_not_called()

	def test_authentic_request_passes_account_and_signature_validation(self):
		signature = RequestValidator("fictional-ci-auth-token").compute_signature(self.url, self.args)
		with self.request(signature):
			self.assertIs(api.validate_twilio_request(self.args), self.twilio)

	def test_authentic_wrong_application_remains_denied(self):
		self.args["ApplicationSid"] = "APother"
		signature = RequestValidator("fictional-ci-auth-token").compute_signature(self.url, self.args)
		with self.request(signature), self.assertRaises(frappe.PermissionError):
			api.validate_twilio_request(self.args, require_application_sid=True)


def _Refused(msg, code=None):
	return TwilioRestException(400, "https://api.twilio.com/fictional", msg=msg, code=code)


def _callback_args():
	return {
		"AccountSid": "ACfictional",
		"ParentCallSid": "CAfictionalparent",
		"CallSid": "CAfictionalchild",
		"CallStatus": "completed",
		"CallDuration": "42",
		"From": "+520000000000",
		"To": "client:fictional",
	}


class TestTwilioStatusCallback(unittest.TestCase):
	def setUp(self):
		self.addCleanup(frappe.db.rollback)
		self.enterContext(patch.object(api, "validate_twilio_request", return_value=MagicMock()))
		self.enterContext(
			patch.object(api, "update_call_log", return_value=frappe._dict(name="CRM-CALL-FICTIONAL"))
		)
		self.logged = self.enterContext(patch.object(api.frappe, "log_error"))

	def _run_callback(self, refusal):
		client = MagicMock()
		client.calls.return_value.user_defined_messages.create.side_effect = refusal
		with patch.object(api.Twilio, "get_twilio_client", return_value=client):
			api.update_call_status_info(**_callback_args())

	def test_call_already_ended_is_not_an_error(self):
		self._run_callback(_Refused("Unable to create record: Call is not in the expected state", code=21220))
		self.logged.assert_not_called()

	def test_pstn_leg_with_no_client_listener_is_not_an_error(self):
		self._run_callback(
			_Refused("Unable to create record: Client message not supported for PSTN calls", code=400)
		)
		self.logged.assert_not_called()

	def test_an_unexpected_failure_is_recorded_but_the_callback_still_succeeds(self):
		self._run_callback(RuntimeError("fictional transport failure"))
		self.logged.assert_called_once()

	def test_a_successful_push_records_nothing(self):
		self._run_callback(None)
		self.logged.assert_not_called()

	def test_a_missing_call_log_still_fails_the_callback(self):
		with patch.object(api, "update_call_log", return_value=None):
			with self.assertRaises(frappe.DoesNotExistError):
				api.update_call_status_info(**_callback_args())

	def test_logging_failure_cannot_fail_the_callback(self):
		self.logged.side_effect = RuntimeError("Error Log unavailable")
		with patch.object(api.logging, "getLogger") as logger:
			self._run_callback(RuntimeError("transport failure"))
			logger.return_value.error.assert_called_once()

	def test_both_logging_outputs_can_fail(self):
		self.logged.side_effect = RuntimeError("Error Log unavailable")
		with patch.object(api.logging, "getLogger", side_effect=RuntimeError("logger unavailable")):
			self._run_callback(RuntimeError("transport failure"))

	def test_unrelated_exception_with_matching_text_is_reported(self):
		self._run_callback(RuntimeError("client message not supported"))
		self.logged.assert_called_once()

	def test_error_report_links_call_without_raw_sdk_details(self):
		self._run_callback(RuntimeError("access_token=fictional-secret +520000000000"))
		kwargs = self.logged.call_args.kwargs
		self.assertEqual(kwargs["reference_name"], "CAfictionalparent")
		self.assertNotIn("fictional-secret", kwargs["message"])
		self.assertNotIn("+520000000000", kwargs["message"])

	def test_unexpected_twilio_error_keeps_diagnostic_codes(self):
		self._run_callback(
			TwilioRestException(401, "https://api.twilio.com/fictional", code=20003, msg="secret")
		)
		message = self.logged.call_args.kwargs["message"]
		self.assertIn("Twilio code=20003", message)
		self.assertIn("HTTP status=401", message)
		self.assertNotIn("secret", message)


def _child_leg_args(**extra):
	return {**_callback_args(), "CallStatus": "in-progress", "Direction": "outbound-dial", **extra}


class TestChildLegStatusPush(unittest.TestCase):
	def setUp(self):
		self.addCleanup(frappe.db.rollback)
		self.enterContext(patch.object(api, "validate_twilio_request", return_value=MagicMock()))
		self.enterContext(
			patch.object(api, "update_call_log", return_value=frappe._dict(name="CRM-CALL-FICTIONAL"))
		)
		self.logged = self.enterContext(patch.object(api.frappe, "log_error"))
		self.file_log = self.enterContext(patch.object(api.frappe, "logger")).return_value

	def _run(self, refusal, **args):
		client = MagicMock()
		client.calls.return_value.user_defined_messages.create.side_effect = refusal
		with patch.object(api.Twilio, "get_twilio_client", return_value=client):
			api.update_call_status_info(**_child_leg_args(**args))

	def test_bare_400_on_a_child_leg_goes_to_the_log_file_not_the_error_log(self):
		self._run(TwilioRestException(400, "https://api.twilio.com/fictional", msg="Bad request", code=400))
		self.logged.assert_not_called()
		self.file_log.info.assert_called_once()
		self.assertIn("CAfictionalparent", self.file_log.info.call_args.args)

	def test_bare_400_without_a_twilio_code_is_also_expected(self):
		self._run(TwilioRestException(400, "https://api.twilio.com/fictional", msg="Bad request"))
		self.logged.assert_not_called()

	def test_a_child_leg_refused_for_another_reason_is_still_recorded(self):
		self._run(TwilioRestException(401, "https://api.twilio.com/fictional", msg="secret", code=20003))
		self.logged.assert_called_once()
		self.file_log.info.assert_not_called()

	def test_a_coded_400_on_a_child_leg_is_still_recorded(self):
		self._run(TwilioRestException(400, "https://api.twilio.com/fictional", msg="Invalid", code=21201))
		self.logged.assert_called_once()

	def test_a_bare_400_outside_a_child_leg_is_still_recorded(self):
		self._run(
			TwilioRestException(400, "https://api.twilio.com/fictional", msg="Bad request", code=400),
			Direction="inbound",
		)
		self.logged.assert_called_once()

	def test_a_log_file_failure_cannot_fail_the_callback(self):
		self.file_log.info.side_effect = OSError("disk full")
		self._run(TwilioRestException(400, "https://api.twilio.com/fictional", msg="Bad request", code=400))
		self.logged.assert_not_called()

	def test_the_classifier_needs_the_callback_to_trust_a_bare_400(self):
		refusal = TwilioRestException(400, "https://api.twilio.com/fictional", msg="Bad request", code=400)
		self.assertFalse(api.is_expected_user_message_rejection(refusal))
		self.assertTrue(api.is_expected_user_message_rejection(refusal, frappe._dict(_child_leg_args())))


def _call_details():
	return frappe._dict(status="in-progress", duration="12", start_time=None, end_time=None)


class TestUpdateCallLogWriteConflict(unittest.TestCase):
	def setUp(self):
		self.addCleanup(frappe.db.rollback)
		self.twilio = MagicMock()
		self.twilio.get_call_info.return_value = _call_details()
		self.enterContext(patch.object(api.Twilio, "connect", return_value=self.twilio))
		self.enterContext(patch.object(api.frappe.db, "exists", return_value=True))
		self.rollback = self.enterContext(patch.object(api.frappe.db, "rollback"))
		self.enterContext(patch.object(api.frappe.db, "commit"))
		self.logged = self.enterContext(patch.object(api.frappe, "log_error"))

	def _saves(self, *outcomes):
		return self.enterContext(patch.object(api, "_save_call_details", side_effect=list(outcomes)))

	def test_a_1020_is_retried_once_after_a_rollback_and_not_logged(self):
		saved = frappe._dict(name="CAfictional")
		save = self._saves(frappe.QueryDeadlockError("1020 Record has changed since last read"), saved)
		self.assertIs(api.update_call_log("CAfictional", status="completed"), saved)
		self.assertEqual(save.call_count, 2)
		self.rollback.assert_called_once()
		self.logged.assert_not_called()

	def test_the_retry_locks_the_log_before_asking_twilio_again(self):
		"""Its read view must open under the lock, or the callbacks committing during the Twilio fetch make the retry fail with 1020 too."""
		order = MagicMock()
		lock = self.enterContext(patch.object(api, "_lock_call_log"))
		order.attach_mock(self.rollback, "rollback")
		order.attach_mock(lock, "lock")
		order.attach_mock(self.twilio.get_call_info, "fetch")
		self._saves(frappe.QueryDeadlockError("1020"), frappe._dict(name="CAfictional"))
		api.update_call_log("CAfictional", status="ringing")
		names = [c[0] for c in order.mock_calls]
		self.assertEqual(names, ["fetch", "rollback", "lock", "fetch"])
		lock.assert_called_once_with("CAfictional")

	def test_a_raw_driver_1020_is_also_retried(self):
		saved = frappe._dict(name="CAfictional")
		self._saves(Exception(1020, "Record has changed since last read"), saved)
		self.assertIs(api.update_call_log("CAfictional"), saved)
		self.logged.assert_not_called()

	def test_a_second_conflict_is_logged_and_raised(self):
		save = self._saves(frappe.QueryDeadlockError("1020"), frappe.QueryDeadlockError("1020"))
		with self.assertRaises(frappe.QueryDeadlockError):
			api.update_call_log("CAfictional")
		self.assertEqual(save.call_count, 2)
		self.logged.assert_called_once()

	def test_any_other_failure_is_logged_and_raised_without_a_retry(self):
		save = self._saves(frappe.ValidationError("fictional"))
		with self.assertRaises(frappe.ValidationError):
			api.update_call_log("CAfictional")
		self.assertEqual(save.call_count, 1)
		self.rollback.assert_called_once()
		self.assertEqual(self.logged.call_args.kwargs["reference_name"], "CAfictional")

	def test_a_failed_save_is_not_reported_to_twilio_as_a_missing_log(self):
		self.enterContext(
			patch.object(api, "_save_call_details", side_effect=frappe.ValidationError("fictional"))
		)
		with patch.object(api, "validate_twilio_request", return_value=MagicMock()):
			for callback in (api.update_call_status_info, api.update_recording_info):
				with (
					self.subTest(callback=callback.__name__),
					self.assertRaises(frappe.ValidationError) as caught,
				):
					callback(**_callback_args(), RecordingUrl="https://example.invalid/fictional.mp3")
				self.assertNotIsInstance(caught.exception, frappe.DoesNotExistError)

	def test_a_log_that_does_not_exist_is_still_not_found(self):
		with (
			patch.object(api.frappe.db, "exists", return_value=False),
			patch.object(api, "validate_twilio_request", return_value=MagicMock()),
			self.assertRaises(frappe.DoesNotExistError),
		):
			api.update_call_status_info(**_callback_args())

	def test_the_retry_saves_what_twilio_says_now_not_the_first_fetch(self):
		stale = _call_details()
		fresh = frappe._dict(status="completed", duration="57", start_time=None, end_time=None)
		self.twilio.get_call_info.side_effect = [stale, fresh]
		saved = frappe._dict(name="CAfictional")
		save = self._saves(frappe.QueryDeadlockError("1020"), saved)
		api.update_call_log("CAfictional", status="in-progress")
		first, retry = save.call_args_list
		self.assertIs(first.args[1], stale)
		self.assertFalse(first.kwargs.get("keep_final_status"))
		self.assertIs(retry.args[1], fresh)
		self.assertEqual(retry.args[2], "in-progress")
		self.assertTrue(retry.kwargs["keep_final_status"])


class TestSaveCallDetails(unittest.TestCase):
	"""What a save writes on the CRM Call Log, the first time and after a conflict."""

	def setUp(self):
		self.addCleanup(frappe.db.rollback)
		self.log = MagicMock(status="Completed", duration="57")
		self.enterContext(patch.object(api.frappe, "get_doc", return_value=self.log))
		self.enterContext(patch.object(api.frappe.db, "commit"))

	def test_a_retry_never_moves_a_finished_call_back(self):
		api._save_call_details("CAfictional", _call_details(), "in-progress", keep_final_status=True)
		self.assertEqual(self.log.status, "Completed")
		self.assertEqual(self.log.duration, "12")
		self.log.save.assert_called_once_with(ignore_permissions=True)

	def test_a_retry_still_writes_a_final_status(self):
		self.log.status = "In Progress"
		api._save_call_details("CAfictional", _call_details(), "completed", keep_final_status=True)
		self.assertEqual(self.log.status, "Completed")

	def test_a_retry_moves_one_final_status_to_another(self):
		api._save_call_details("CAfictional", _call_details(), "no-answer", keep_final_status=True)
		self.assertEqual(self.log.status, "No Answer")

	def test_the_first_save_writes_the_callback_status_as_before(self):
		api._save_call_details("CAfictional", _call_details(), "in-progress")
		self.assertEqual(self.log.status, "In Progress")


class TestTwilioLogFile(unittest.TestCase):
	def test_info_lines_reach_the_log_file_outside_the_dev_server(self):
		import logging

		logger = logging.getLogger("crm.twilio-fictional-site")
		logger.setLevel(logging.ERROR)
		with patch.object(api.frappe, "logger", return_value=logger):
			self.assertTrue(api._twilio_log().isEnabledFor(logging.INFO))


TOKEN = "fictional-ci-auth-token"

CALLBACK = "https://crm.example.invalid/api/method/crm.integrations.twilio.api.sip_voice"

PARAMETERS = {"AccountSid": "ACfictional", "From": "sip:operator@example.invalid", "To": "+520000000000"}


class TestTwilioVerification(unittest.TestCase):
	def request(self, *, parameters=None, query="", signature=None, method="POST", content_type=None):
		parameters = PARAMETERS if parameters is None else parameters
		url = CALLBACK + ("?" + query if query else "")
		if signature is None:
			signature = RequestValidator(TOKEN).compute_signature(url, parameters if method == "POST" else {})
		return Request(
			EnvironBuilder(
				path="/api/method/crm.integrations.twilio.api.sip_voice" + ("?" + query if query else ""),
				# Internal reverse-proxy URL is deliberately different from the configured callback URL.
				base_url="http://backend:8000",
				method=method,
				data=parameters if method == "POST" else None,
				content_type=content_type,
				headers={"X-Twilio-Signature": signature},
			).get_environ()
		)

	def test_signed_post_uses_configured_public_callback_behind_proxy(self):
		self.assertTrue(request_is_authentic(self.request(), TOKEN, CALLBACK))

	def test_missing_or_wrong_signature_is_denied_even_with_matching_account_sid(self):
		for signature in ("", "forged"):
			with self.subTest(signature=signature):
				self.assertFalse(request_is_authentic(self.request(signature=signature), TOKEN, CALLBACK))

	def test_changed_destination_is_denied(self):
		signature = RequestValidator(TOKEN).compute_signature(CALLBACK, PARAMETERS)
		request = self.request(parameters={**PARAMETERS, "To": "+529999999999"}, signature=signature)
		self.assertFalse(request_is_authentic(request, TOKEN, CALLBACK))

	def test_signature_for_another_callback_is_denied(self):
		self.assertFalse(request_is_authentic(self.request(), TOKEN, CALLBACK + "/other"))

	def test_missing_configured_secret_or_request_is_denied(self):
		self.assertFalse(request_is_authentic(self.request(), None, CALLBACK))
		self.assertFalse(request_is_authentic(None, TOKEN, CALLBACK))

	def test_query_encoding_is_preserved(self):
		request = self.request(query="route=a%2Fb&space=a%20b")
		self.assertTrue(request_is_authentic(request, TOKEN, CALLBACK))

	def test_signed_get_remains_compatible(self):
		self.assertTrue(
			request_is_authentic(self.request(method="GET", query="AccountSid=ACfictional"), TOKEN, CALLBACK)
		)

	def test_signed_get_cannot_override_signed_arguments_with_unsigned_form_body(self):
		url = CALLBACK + "?AccountSid=ACfictional&To=%2B520000000000"
		signature = RequestValidator(TOKEN).compute_signature(url, {})
		request = Request(
			EnvironBuilder(
				path=url,
				method="GET",
				data={"To": "+529999999999"},
				headers={"X-Twilio-Signature": signature},
			).get_environ()
		)
		# Frappe reads the form before the endpoint; consuming it must not hide the body.
		request.environ.pop("CONTENT_LENGTH", None)
		request.environ["wsgi.input_terminated"] = True
		self.assertEqual(request.form["To"], "+529999999999")
		self.assertIsNone(request.content_length)
		self.assertEqual(request.get_data(), b"")
		self.assertFalse(request_is_authentic(request, TOKEN, CALLBACK))

	def test_signed_get_cannot_override_signed_arguments_with_unsigned_json_body(self):
		url = CALLBACK + "?AccountSid=ACfictional"
		signature = RequestValidator(TOKEN).compute_signature(url, {})
		request = Request(
			EnvironBuilder(
				path=url,
				method="GET",
				data='{"To":"+529999999999"}',
				content_type="application/json",
				headers={"X-Twilio-Signature": signature},
			).get_environ()
		)
		request.environ.pop("CONTENT_LENGTH", None)
		request.environ["wsgi.input_terminated"] = True
		self.assertEqual(request.get_json()["To"], "+529999999999")
		self.assertIsNone(request.content_length)
		self.assertFalse(request_is_authentic(request, TOKEN, CALLBACK))

	def test_duplicate_form_values_remain_part_of_the_signature(self):
		parameters = MultiDict([*PARAMETERS.items(), ("Custom", "one"), ("Custom", "two")])
		self.assertTrue(request_is_authentic(self.request(parameters=parameters), TOKEN, CALLBACK))

	def test_unsigned_json_body_is_not_accepted_as_empty_form(self):
		request = self.request(
			parameters='{"AccountSid":"ACfictional"}', signature="unused", content_type="application/json"
		)
		self.assertFalse(request_is_authentic(request, TOKEN, CALLBACK))
