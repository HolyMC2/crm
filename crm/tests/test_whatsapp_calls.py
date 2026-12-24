"""Customers' calls to the shop's WhatsApp number: who rings, who answers, what the log keeps, the owner's switch."""

import json
import sys
import types
import unittest
from datetime import date, datetime, time, timedelta
from unittest.mock import MagicMock, patch

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import now_datetime

from crm.api import whatsapp_calls as api
from crm.integrations.whatsapp_calls import calls, events, hours, live, provider, recording, switch
from crm.telephony import line, reach, registry
from crm.telephony.answer import HangUp

ANSWERS, OTHER, OUTSIDER = "wa-tere@example.com", "wa-jenni@example.com", "wa-nadie@example.com"
CUSTOMER, SHOP = "5216671112233", "+526690000001"
OFFER, ANSWER = "v=0\r\ncustomer", "v=0\r\nshop"


def day(name, start, end):
	return frappe._dict(workday=name, start_time=time(*start), end_time=time(*end))


WEEK = [
	day("Monday", (9, 0), (14, 0)),
	day("Monday", (16, 0), (20, 0)),
	day("Tuesday", (9, 0), (20, 0)),
]


class TestHoursForMeta(unittest.TestCase):
	def settings(self, **extra):
		return frappe._dict(office_hours_enabled=1, working_hours=WEEK, **extra)

	def test_the_week_in_metas_words_and_the_shops_time_zone(self):
		with patch.object(frappe.utils, "get_system_timezone", return_value="America/Bogota"):
			out = hours.for_meta(self.settings(), date(2026, 12, 21))
		self.assertEqual((out["status"], out["timezone_id"]), ("ENABLED", "America/Bogota"))
		self.assertEqual(
			out["weekly_operating_hours"],
			[
				{"day_of_week": "MONDAY", "open_time": "0900", "close_time": "1400"},
				{"day_of_week": "MONDAY", "open_time": "1600", "close_time": "2000"},
				{"day_of_week": "TUESDAY", "open_time": "0900", "close_time": "2000"},
			],
		)

	def test_a_shop_without_office_hours_is_always_reachable(self):
		self.assertEqual(hours.for_meta(frappe._dict(), date(2026, 12, 21)), {"status": "DISABLED"})

	def test_a_holiday_closes_its_weekday_until_it_has_passed(self):
		with (
			patch.object(frappe.utils, "get_system_timezone", return_value="America/Bogota"),
			patch.object(frappe, "get_all", return_value=[date(2026, 12, 22)]) as read,
		):
			out = hours.for_meta(self.settings(holiday_list="Días feriados"), date(2026, 12, 21))
		self.assertEqual({row["day_of_week"] for row in out["weekly_operating_hours"]}, {"MONDAY"})
		window = read.call_args.kwargs["filters"]["date"][1]
		self.assertEqual(window, [date(2026, 12, 21), date(2026, 12, 27)])

	def test_more_than_two_ranges_a_day_join_the_closest(self):
		ranges = [("0800", "1000"), ("1030", "1300"), ("1600", "2000")]
		self.assertEqual(hours._join(ranges), [("0800", "1300"), ("1600", "2000")])
		self.assertEqual(hours._join([("0800", "1200"), ("1100", "1300")]), [("0800", "1300")])


class WhatsAppCallCase(IntegrationTestCase):
	def setUp(self):
		if not provider.available():
			self.skipTest("calls need a frappe_whatsapp that carries them")
		self.addCleanup(frappe.db.rollback)
		self.addCleanup(frappe.set_user, "Administrator")
		self.enterContext(patch.object(frappe.db, "commit"))
		for email in (ANSWERS, OTHER, OUTSIDER):
			self.person(email)
		frappe.db.set_value("WhatsApp Account", {"name": ["is", "set"]}, "calls_enabled", 0)
		self.account = frappe.get_doc(
			{
				"doctype": "WhatsApp Account",
				"account_name": "Llamadas de prueba",
				"status": "Active",
				"mode": "Live",
				"url": "https://graph.facebook.com",
				"version": "v25.0",
				"phone_id": "990011",
				"business_id": "990012",
				"app_id": "990013",
				"webhook_verify_token": "fictional",
				"display_phone_number": "+52 669 000 0001",
				"calls_enabled": 1,
			}
		).insert(ignore_permissions=True)
		for email in (ANSWERS, OTHER):
			self.on_the_line(email)
		self.sent = []
		self.enterContext(
			patch.object(
				live,
				"publish_to_users",
				side_effect=lambda event, message, users: self.sent.append(
					(message["kind"], [u for u in users if u], message)
				),
			)
		)
		self.pushed = self.enterContext(patch.object(live, "push"))
		self.enterContext(patch.object(reach, "signed_in", side_effect=lambda users: set(users)))
		self.enterContext(
			patch.object(line, "settings", return_value=frappe._dict(call_ring_rule="list", call_voicemail=1))
		)
		self.call_id = "wacid.test" + frappe.generate_hash(length=10)
		self.meta = MagicMock()
		from frappe_whatsapp import calling

		for name in ("answer", "reject", "hang_up", "place", "permission"):
			self.enterContext(patch.object(calling, name, getattr(self.meta, name)))
		self.refusal = calling.CallingError

	def person(self, email):
		if not frappe.db.exists("User", email):
			frappe.get_doc(
				{
					"doctype": "User",
					"email": email,
					"first_name": email.split("@")[0],
					"send_welcome_email": 0,
					"user_type": "System User",
					"roles": [{"role": "Sales User"}],
				}
			).insert(ignore_permissions=True)

	def on_the_line(self, email):
		if frappe.db.exists("CRM Telephony Agent", email):
			frappe.delete_doc("CRM Telephony Agent", email, force=True)
		frappe.get_doc({"doctype": "CRM Telephony Agent", "user": email, "whatsapp_number": SHOP}).insert(
			ignore_permissions=True
		)

	def event(self, kind, direction="Incoming", **extra):
		return {
			"kind": kind,
			"account": self.account.name,
			"phone_id": "990011",
			"call_id": self.call_id,
			"direction": direction,
			"peer": CUSTOMER,
			"peer_id": "",
			"profile_name": "Ana",
			"sdp": OFFER,
			"status": "",
			"error_code": None,
			"at": now_datetime(),
			"started_at": None,
			"ended_at": None,
			"duration": 0,
			**extra,
		}

	def log(self):
		return frappe.get_doc("CRM Call Log", self.call_id)

	def heard(self, kind):
		return [sorted(users) for what, users, _message in self.sent if what == kind]


class TestThePhoneNotice(unittest.TestCase):
	def test_a_call_wakes_the_phone_and_a_ringing_one_is_dropped_when_it_ends(self):
		noted = []

		def pushed(urgent):
			router = types.SimpleNamespace(anotar=lambda *args, **more: noted.append((*args, more["notice"])))
			with (
				patch.object(frappe, "get_installed_apps", return_value=["crm", "doco_marketing"]),
				patch.object(frappe, "enqueue") as enqueue,
				patch.dict(sys.modules, {"doco.docoutils.entrega": types.SimpleNamespace(clientes=router)}),
			):
				live.push([ANSWERS], title="Llamada", body="Tere", call_id="c-1", urgent=urgent)
			return enqueue.call_args.kwargs

		self.assertEqual([pushed(True)[k] for k in ("urgency", "ttl")], ["high", live.RINGING_SECONDS])
		self.assertEqual(noted, [], "a ringing one is not told again")
		missed = pushed(False)
		self.assertEqual([missed[k] for k in ("urgency", "ttl")], ["high", None])
		self.assertEqual(noted, [([ANSWERS], ("CRM Call Log", "c-1"), missed["notice"])])


class TestIncoming(WhatsAppCallCase):
	def test_it_rings_everyone_on_the_line_in_muelle_and_on_their_phones(self):
		events.handle(self.event("connect"))
		self.assertEqual(self.heard("ringing"), [sorted([ANSWERS, OTHER])])
		self.assertEqual(self.sent[0][2]["sdp"], OFFER)
		self.assertTrue(self.pushed.call_args.kwargs["urgent"])
		log = self.log()
		self.assertEqual((log.telephony_medium, log.type, log.status), ("WhatsApp", "Incoming", "Ringing"))
		self.assertEqual((log.get("from"), log.to), ("+" + CUSTOMER, SHOP))
		self.assertEqual(sorted(json.loads(log.ring_log)["rang"]), sorted([ANSWERS, OTHER]))

	def test_metas_repeat_and_a_call_that_is_long_over_ring_nobody(self):
		events.handle(self.event("connect"))
		events.handle(self.event("connect"))
		self.assertEqual(len(self.heard("ringing")), 1)
		self.call_id += "old"
		events.handle(self.event("connect", at=now_datetime() - timedelta(minutes=10)))
		self.assertEqual(len(self.heard("ringing")), 1)
		self.assertEqual(self.log().status, "No Answer")

	def test_the_message_fallback_rings_the_list_because_whatsapp_takes_no_message(self):
		rules = frappe._dict(call_ring_rule="shift", call_ring_fallback="message", call_voicemail=1)
		with (
			patch.object(line, "settings", return_value=rules),
			patch("crm.call_rule.staff", return_value={"kept": True, "team": [], "at_work": []}),
		):
			events.handle(self.event("connect"))
		self.assertEqual(self.heard("ringing"), [sorted([ANSWERS, OTHER])])

	def test_closed_with_a_message_for_phone_calls_just_does_not_ring(self):
		rules = frappe._dict(call_after_hours=1, call_after_hours_message="Cerrado", call_voicemail=1)
		with (
			patch.object(line, "settings", return_value=rules),
			patch.object(line, "is_closed", return_value=True),
		):
			steps = line.incoming(provider.WhatsAppProvider(), caller=CUSTOMER, number=SHOP, call_id=None)
		self.assertEqual(steps, [HangUp()])

	def test_the_first_to_answer_takes_it_and_the_others_stop(self):
		events.handle(self.event("connect"))
		calls.answer(self.call_id, ANSWER, ANSWERS)
		self.assertEqual(self.meta.answer.call_args.args[1:], (self.call_id, ANSWER))
		self.assertEqual(self.heard("taken"), [[OTHER]])
		self.assertEqual((self.log().receiver, self.log().status), (ANSWERS, "In Progress"))
		with self.assertRaisesRegex(frappe.ValidationError, "wa-tere|contest|answered"):
			calls.answer(self.call_id, ANSWER, OTHER)
		self.assertEqual(self.meta.answer.call_count, 1)

	def test_someone_it_never_rang_cannot_take_decline_or_end_it(self):
		events.handle(self.event("connect"))
		for act in (
			lambda: calls.answer(self.call_id, ANSWER, OUTSIDER),
			lambda: calls.decline(self.call_id, OUTSIDER),
			lambda: calls.hang_up(self.call_id, OUTSIDER),
		):
			with self.assertRaises(frappe.PermissionError):
				act()
		self.meta.answer.assert_not_called()
		self.meta.hang_up.assert_not_called()

	def test_when_meta_refuses_the_answer_it_keeps_ringing(self):
		events.handle(self.event("connect"))
		self.meta.answer.side_effect = self.refusal("provider_unreachable")
		with self.assertRaises(frappe.ValidationError):
			calls.answer(self.call_id, ANSWER, ANSWERS)
		log = self.log()
		self.assertEqual((log.status, log.receiver, log.answered_leg), ("Ringing", None, ""))
		self.meta.answer.side_effect = None
		calls.answer(self.call_id, ANSWER, OTHER)
		self.assertEqual(self.log().receiver, OTHER)

	def test_the_customer_hears_a_no_only_when_everyone_declined(self):
		events.handle(self.event("connect"))
		calls.decline(self.call_id, ANSWERS)
		self.meta.reject.assert_not_called()
		self.assertEqual([c["call_id"] for c in calls.ringing(OTHER)], [self.call_id])
		self.assertEqual(calls.ringing(ANSWERS), [])
		calls.decline(self.call_id, OTHER)
		self.meta.reject.assert_called_once()
		self.assertEqual(self.log().status, "Busy")

	def test_a_call_nobody_took_is_missed_and_the_phones_say_so(self):
		events.handle(self.event("connect"))
		self.pushed.reset_mock()
		events.handle(self.event("terminate", status="COMPLETED"))
		log = self.log()
		self.assertEqual((log.status, log.dial_outcome), ("No Answer", "no-answer"))
		self.assertEqual(self.heard("ended"), [sorted([ANSWERS, OTHER])])
		self.assertEqual(sorted(self.pushed.call_args.args[0]), sorted([ANSWERS, OTHER]))
		self.assertEqual(calls.ringing(ANSWERS), [])

	def test_an_answered_call_keeps_metas_times(self):
		events.handle(self.event("connect"))
		calls.answer(self.call_id, ANSWER, ANSWERS)
		start = datetime(2026, 12, 22, 11, 0)
		end = start + timedelta(seconds=95)
		events.handle(
			self.event("terminate", status="COMPLETED", started_at=start, ended_at=end, duration=95)
		)
		log = self.log()
		self.assertEqual((log.status, log.duration, log.end_time), ("Completed", 95, end))

	def test_an_end_whose_beginning_was_lost_is_still_a_missed_call(self):
		events.handle(self.event("terminate", status="COMPLETED"))
		self.assertEqual((self.log().type, self.log().status), ("Incoming", "No Answer"))

	def test_a_conflict_on_the_log_is_tried_again_and_other_failures_are_reported(self):
		conflict = frappe.QueryDeadlockError("1020")
		with (
			patch.object(events, "incoming", side_effect=[conflict, None]) as handler,
			patch.object(frappe.db, "rollback"),
		):
			events.handle(self.event("connect"))
			self.assertEqual(handler.call_count, 2)
		with (
			patch.object(events, "incoming", side_effect=KeyError("x")),
			patch.object(frappe.db, "rollback"),
			patch.object(frappe, "log_error") as reported,
		):
			events.handle(self.event("connect"))
		self.assertEqual(reported.call_args.kwargs["reference_name"], self.call_id)


class TestOutgoing(WhatsAppCallCase):
	def place(self):
		self.meta.place.return_value = self.call_id
		return calls.place("667 111 2233", ANSWER, ANSWERS)

	def test_the_call_goes_to_the_customers_own_spelling_and_the_audio_comes_back(self):
		frappe.get_doc(
			{
				"doctype": "WhatsApp Message",
				"type": "Incoming",
				"from": CUSTOMER,
				"message": "hola",
				"message_id": "wamid." + frappe.generate_hash(length=8),
				"content_type": "text",
				"whatsapp_account": self.account.name,
			}
		).insert(ignore_permissions=True)
		with patch("frappe_whatsapp.channel.site_region", return_value="MX"):
			out = self.place()
		self.assertEqual(self.meta.place.call_args.args[1:], (CUSTOMER, ANSWER))
		self.assertEqual(out, {"call_id": self.call_id, "sdp": ""})
		self.assertEqual((self.log().caller, self.log().type), (ANSWERS, "Outgoing"))
		events.handle(self.event("connect", "Outgoing", sdp=OFFER))
		self.assertEqual(self.heard("audio"), [[ANSWERS]])

	def test_audio_that_came_before_the_log_is_in_the_answer(self):
		events.handle(self.event("connect", "Outgoing", sdp=OFFER))
		self.assertEqual(self.sent, [])
		with patch("frappe_whatsapp.channel.site_region", return_value="MX"):
			self.assertEqual(self.place()["sdp"], OFFER)

	def test_only_the_caller_follows_the_call_without_a_socket(self):
		with patch("frappe_whatsapp.channel.site_region", return_value="MX"):
			self.place()
		events.handle(self.event("connect", "Outgoing", sdp=OFFER))
		self.assertEqual(calls.progress(self.call_id, ANSWERS), {"status": "Initiated", "sdp": OFFER})
		with self.assertRaises(frappe.PermissionError):
			calls.progress(self.call_id, OTHER)

	def test_the_log_follows_the_customers_phone(self):
		with patch("frappe_whatsapp.channel.site_region", return_value="MX"):
			self.place()
		for said, status in (("RINGING", "Ringing"), ("ACCEPTED", "In Progress")):
			events.handle({"kind": "status", "call_id": self.call_id, "status": said, "at": now_datetime()})
			self.assertEqual(self.log().status, status)
		calls.hang_up(self.call_id, ANSWERS)
		self.meta.hang_up.assert_called_once()
		events.handle({"kind": "status", "call_id": self.call_id, "status": "RINGING", "at": now_datetime()})
		self.assertEqual(self.log().status, "Completed")

	def test_a_declined_and_an_unanswered_call_read_as_such(self):
		with patch("frappe_whatsapp.channel.site_region", return_value="MX"):
			self.place()
		events.handle({"kind": "status", "call_id": self.call_id, "status": "REJECTED", "at": now_datetime()})
		events.handle(self.event("terminate", "Outgoing", status="COMPLETED"))
		self.assertEqual(self.log().status, "Busy")
		self.call_id += "b"
		with patch("frappe_whatsapp.channel.site_region", return_value="MX"):
			self.place()
		events.handle(self.event("terminate", "Outgoing", status="COMPLETED"))
		self.assertEqual(self.log().status, "No Answer")

	def test_without_permission_it_says_so_and_whether_it_can_ask(self):
		self.meta.place.side_effect = self.refusal("permission_needed", 138006)
		self.meta.permission.return_value = {"can_ask": True}
		with patch("frappe_whatsapp.channel.site_region", return_value="MX"):
			with patch.object(calls, "_window_open", return_value=True):
				out = calls.place("667 111 2233", ANSWER, ANSWERS)
			self.assertEqual((out["reason"], out["can_ask"]), ("permission_needed", True))
			with patch.object(calls, "_window_open", return_value=False):
				self.assertFalse(calls.place("667 111 2233", ANSWER, ANSWERS)["can_ask"])
		self.assertFalse(frappe.db.exists("CRM Call Log", self.call_id))

	def test_the_question_leaves_as_a_message_of_the_conversation(self):
		frappe.set_user("Administrator")
		with (
			patch("frappe_whatsapp.channel.site_region", return_value="MX"),
			patch.object(calls, "_window_open", return_value=True),
			patch("crm.api.outbox._after_commit"),
		):
			sent = calls.ask("667 111 2233", "ask-" + frappe.generate_hash(length=8), "Administrator")
		payload = json.loads(frappe.db.get_value("CRM Outbound Intent", sent["name"], "payload"))
		self.assertEqual(payload["interactive"]["type"], "call_permission_request")
		self.assertEqual(sent["text"], payload["interactive"]["body"]["text"])

	def test_a_conversation_someone_else_answers_is_theirs_to_ask_in(self):
		from crm.api import conversations, outbox_bridge

		peer = "526671112233"
		# Reaches every shop's conversations, as whoever attends them all does.
		if frappe.db.exists("Role", "Marketing Manager"):
			frappe.get_doc("User", ANSWERS).add_roles("Marketing Manager")
		doc = conversations.get_or_create("WhatsApp", self.account.phone_id, peer)
		conversations.internal_take_for_reply(doc.name, ANSWERS, "first")
		with self.assertRaises(outbox_bridge.NativeSendRefused):
			outbox_bridge.conversation_for_reply(self.account, peer, "Administrator", "second")


class TestSwitch(WhatsAppCallCase):
	def setUp(self):
		super().setUp()
		from frappe_whatsapp import calling

		self.account.db_set("calls_enabled", 0)
		self.written = self.enterContext(patch.object(calling, "write_settings"))
		self.listen = self.enterContext(patch.object(calling, "listen"))
		self.enterContext(patch.object(calling, "listens", return_value=True))
		self.enterContext(patch.object(calling, "read_settings", return_value={"status": "ENABLED"}))

	def row(self):
		return next(row for row in switch.numbers() if row["account"] == self.account.name)

	def test_turning_it_on_tells_meta_and_seats_whoever_answers_the_phone(self):
		frappe.db.set_value(
			"CRM Telephony Agent", OTHER, {"whatsapp_number": "", "twilio_number": "+15550001"}
		)
		switch.turn(self.account.name, True)
		self.listen.assert_called_once()
		sent = self.written.call_args.args[1]
		self.assertEqual((sent["status"], sent["callback_permission_status"]), ("ENABLED", "ENABLED"))
		self.assertTrue(provider.WhatsAppProvider().enabled())
		self.assertEqual(frappe.db.get_value("CRM Telephony Agent", OTHER, "whatsapp_number"), SHOP)
		self.assertEqual((self.row()["on"], self.row()["problem"]), (True, ""))
		switch.turn(self.account.name, False)
		self.assertEqual(self.written.call_args.args[1], {"status": "DISABLED"})
		self.assertFalse(provider.WhatsAppProvider().enabled())

	def test_when_meta_says_no_nothing_changes_and_the_owner_reads_why(self):
		self.written.side_effect = self.refusal("number_not_eligible", 138015)
		with self.assertRaisesRegex(frappe.ValidationError, "2,000"):
			switch.turn(self.account.name, True)
		self.assertFalse(frappe.db.get_value("WhatsApp Account", self.account.name, "calls_enabled"))

	def test_a_number_meta_switched_off_says_so(self):
		self.account.db_set("calls_enabled", 1)
		with patch("frappe_whatsapp.calling.read_settings", return_value={"status": "DISABLED"}):
			self.assertTrue(self.row()["problem"])

	def test_only_managers_see_or_change_it(self):
		frappe.set_user(ANSWERS)
		for act in (api.numbers, lambda: api.turn(self.account.name, 1), lambda: switch.turn_all(True)):
			with self.assertRaises(frappe.PermissionError):
				act()

	def test_hours_travel_only_when_they_changed(self):
		self.account.db_set("calls_enabled", 1)
		hours.sync()
		hours.sync()
		self.assertEqual(self.written.call_count, 1)

	def test_the_shop_with_both_lines_rings_the_same_people(self):
		self.account.db_set("calls_enabled", 1)
		self.assertIn("whatsapp", [p.key for p in registry.lines()])


class TestRecording(WhatsAppCallCase):
	def setUp(self):
		super().setUp()
		events.handle(self.event("connect"))
		calls.answer(self.call_id, ANSWER, ANSWERS)
		self.on = self.enterContext(patch.object(recording, "wanted", return_value=True))

	def test_it_hangs_from_the_call_and_plays_through_the_calls_own_door(self):
		recording.save(self.call_id, b"opus", "audio/webm;codecs=opus", ANSWERS)
		log = self.log()
		stored = frappe.get_doc("File", {"file_url": log.recording_url})
		self.assertEqual((stored.is_private, stored.attached_to_name), (1, self.call_id))
		from crm.integrations import api as integrations

		with patch("frappe.utils.response.send_private_file", return_value="audio") as sent:
			self.assertEqual(integrations.get_recording_url(self.call_id), "audio")
		self.assertTrue(sent.call_args.args[0].startswith("/files/"))
		log.db_set("recording_url", "/private/files/somebody-elses.pdf")
		with self.assertRaises(frappe.DoesNotExistError):
			integrations.get_recording_url(self.call_id)

	def test_only_the_person_on_the_call_and_only_audio_the_shop_asked_for(self):
		with self.assertRaises(frappe.PermissionError):
			recording.save(self.call_id, b"opus", "audio/webm", OTHER)
		with self.assertRaises(frappe.ValidationError):
			recording.save(self.call_id, b"<html>", "text/html", ANSWERS)
		self.on.return_value = False
		with self.assertRaises(frappe.ValidationError):
			recording.save(self.call_id, b"opus", "audio/webm", ANSWERS)
