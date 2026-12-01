"""«Escribiendo…» and «Visto» for the customer: switches, who may, Webchat and the grant.

Rollback-only fixtures on the Webchat channel (no transport); the WhatsApp and Messenger
transports are doubles that only see the grant CRM lends them.
"""

import unittest
from unittest.mock import patch
from uuid import uuid4

import frappe
from frappe.utils import now_datetime

from crm.api import conversation_signals as signals
from crm.api import conversations as control
from crm.api import webchat as api
from crm.tests import test_webchat as webchat_tests


class TestConversationSignals(unittest.TestCase):
	# The Webchat visitor helpers, reused as plain functions (not their tests). No module-level
	# name holds TestWebchat itself: the loader would collect and run its tests here again.
	configure = webchat_tests.TestWebchat.configure
	request = webchat_tests.TestWebchat.request
	rpc = webchat_tests.TestWebchat.rpc
	send = webchat_tests.TestWebchat.send
	session = webchat_tests.TestWebchat.session
	conversation = webchat_tests.TestWebchat.conversation

	def setUp(self):
		self.point = "signals_" + uuid4().hex
		frappe.db.savepoint(self.point)
		self.addCleanup(lambda: frappe.db.rollback(save_point=self.point))
		self.enterContext(patch.object(frappe.local, "session", frappe._dict(user="Administrator")))
		self.enterContext(
			patch("requests.sessions.Session.request", side_effect=AssertionError("Transport forbidden"))
		)
		self.enterContext(patch("frappe.sendmail", side_effect=AssertionError("Mail forbidden")))
		self.enqueued = self.enterContext(patch("frappe.enqueue"))
		self.enterContext(patch("frappe.publish_realtime"))
		self.enterContext(patch.object(api, "_rate"))
		self.channel = self.configure()
		self.capability = self.rpc("bootstrap", channel_id=self.channel["account_id"])["capability"]
		self.send()
		self.name = self.conversation()
		frappe.db.set_value(
			control.DOCTYPE,
			self.name,
			{"last_customer_message_at": now_datetime(), "control_state": "Human", "human_owner": None},
			update_modified=False,
		)
		self.switch(typing=0, read=0)

	def switch(self, *, typing, read):
		frappe.db.set_single_value(signals.SETTINGS, "show_typing_to_customer", typing)
		frappe.db.set_single_value(signals.SETTINGS, "send_read_receipts", read)

	def history(self):
		return self.rpc("history", capability=self.capability, channel_id=self.channel["account_id"])

	def signal(self, kind):
		return signals.signal(kind, conversation=self.name)

	def deliver_queued(self):
		(_method,), job = self.enqueued.call_args
		self.assertEqual(job["queue"], "short")
		return signals.deliver(job["name"], job["kind"], job["actor"])

	def test_off_until_the_owner_turns_it_on_and_history_says_nothing(self):
		self.assertEqual(self.signal("typing"), {"queued": False, "reason": "off"})
		self.assertEqual(self.signal("read"), {"queued": False, "reason": "off"})
		self.enqueued.assert_not_called()
		history = self.history()
		self.assertNotIn("agent_typing", history)
		self.assertNotIn("seen_at", history)

	def test_typing_shows_in_the_visitor_s_next_history_read(self):
		self.switch(typing=1, read=0)
		self.assertFalse(self.history()["agent_typing"])
		self.assertEqual(self.signal("typing"), {"queued": True})
		self.assertEqual(self.deliver_queued(), "accepted")
		self.assertTrue(self.history()["agent_typing"])
		self.assertNotIn("seen_at", self.history())
		# The same typing moments later is not sent again.
		self.assertEqual(self.signal("typing"), {"queued": False, "reason": "recent"})

	def test_read_marks_the_customer_s_newest_message_once(self):
		self.switch(typing=0, read=1)
		self.assertIsNone(self.history()["seen_at"])
		self.assertEqual(self.signal("read"), {"queued": True})
		self.assertEqual(self.deliver_queued(), "accepted")
		last = frappe.db.get_value(control.DOCTYPE, self.name, "last_customer_message_at")
		self.assertEqual(self.history()["seen_at"], api._public_time(last))
		self.assertEqual(self.signal("read"), {"queued": False, "reason": "recent"})

	def test_someone_else_s_conversation_shows_no_typing_but_may_be_read(self):
		self.switch(typing=1, read=1)
		frappe.db.set_value(control.DOCTYPE, self.name, "human_owner", "Guest", update_modified=False)
		self.assertEqual(self.signal("typing"), {"queued": False, "reason": "owned_by_other"})
		self.assertEqual(self.signal("read"), {"queued": True})

	def test_the_worker_rechecks_before_sending(self):
		self.switch(typing=1, read=0)
		self.assertEqual(self.signal("typing"), {"queued": True})
		frappe.db.set_value(control.DOCTYPE, self.name, "control_state", "Bot", update_modified=False)
		self.assertEqual(self.deliver_queued(), "not_human")
		self.assertFalse(self.history()["agent_typing"])

	def test_a_transport_posts_only_inside_deliver_s_exact_grant(self):
		doc = control._load(self.name)
		seen = {}

		def transport(conversation, kind, target):
			signals.require_signal(
				conversation.provider, conversation.account_id, conversation.peer_id, kind, target
			)
			seen["grant"] = signals.granted_signal()
			return "accepted"

		whatsapp = frappe._dict(doc.as_dict(), provider="WhatsApp")
		with (
			patch.object(signals, "_whatsapp_target", return_value=("row", "wamid.fictional")),
			patch.dict(
				"sys.modules", {"frappe_whatsapp.native_signals": frappe._dict(send_signal=transport)}
			),
			control.conversation_fence(self.name),
		):
			self.assertEqual(signals._send(whatsapp, "read"), "accepted")
		self.assertEqual(
			seen["grant"][1:6], ("WhatsApp", doc.account_id, doc.peer_id, "read", "wamid.fictional")
		)
		self.assertIsNone(signals.granted_signal())
		with self.assertRaises(frappe.PermissionError):
			signals.require_signal("WhatsApp", doc.account_id, doc.peer_id, "read", "wamid.fictional")
