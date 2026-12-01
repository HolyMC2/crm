"""Who may show the customer «escribiendo…» or «Visto» (crm/api/conversation_signals.py), pure.

	cd crm && uvx --python 3.14 python crm/tests/test_conversation_signals_pure.py
"""

import importlib.util
import sys
import types
import unittest
from datetime import datetime, timedelta
from pathlib import Path

if "frappe" not in sys.modules:
	stub = types.ModuleType("frappe")
	stub._ = lambda text, *a, **k: text
	stub.whitelist = lambda **k: lambda f: f
	utils = types.ModuleType("frappe.utils")
	utils.cint = lambda v: int(v or 0)
	utils.get_datetime = lambda v: v if isinstance(v, datetime) else datetime.fromisoformat(str(v))
	utils.now_datetime = datetime.now
	stub.utils = utils
	sys.modules["frappe"] = stub
	sys.modules["frappe.utils"] = utils
if "crm.api.conversations" not in sys.modules:
	for name in ("crm", "crm.api", "crm.api.conversations"):
		sys.modules.setdefault(name, types.ModuleType(name))
	sys.modules["crm.api"].conversations = sys.modules["crm.api.conversations"]

# By path: the crm package's __init__ needs a site; this module's rules do not.
_spec = importlib.util.spec_from_file_location(
	"conversation_signals", Path(__file__).resolve().parents[1] / "api" / "conversation_signals.py"
)
S = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(S)

NOW = datetime(2026, 11, 30, 18, 0)
ME = "tere@example.invalid"


def conv(**values):
	row = {
		"provider": "WhatsApp",
		"control_state": "Human",
		"human_owner": None,
		"provider_control": "Not Applicable",
		"last_customer_message_at": NOW - timedelta(minutes=5),
	}
	row.update(values)
	return row


class TestRefusal(unittest.TestCase):
	def refusal(self, kind="typing", **values):
		return S.refusal(conv(**values), kind, ME, now=NOW)

	def test_the_person_who_has_it_or_nobody_s_conversation_may_type(self):
		self.assertIsNone(self.refusal())
		self.assertIsNone(self.refusal(human_owner=ME))

	def test_someone_else_s_conversation_or_the_bot_s_shows_no_typing(self):
		self.assertEqual(self.refusal(human_owner="jenni@example.invalid"), "owned_by_other")
		for state in ("Bot", "Paused", "Closed"):
			self.assertEqual(self.refusal(control_state=state), "not_human")

	def test_whoever_may_answer_marks_read_whoever_has_it(self):
		self.assertIsNone(self.refusal("read", human_owner="jenni@example.invalid"))
		self.assertIsNone(self.refusal("read", control_state="Bot"))

	def test_messenger_and_instagram_only_while_this_app_has_the_thread(self):
		for provider in ("Messenger", "Instagram"):
			self.assertEqual(
				self.refusal("read", provider=provider, provider_control="Other"), "provider_control_other"
			)
			self.assertIsNone(self.refusal("read", provider=provider, provider_control="Ours"))

	def test_only_inside_the_24_hour_window(self):
		old = NOW - timedelta(hours=25)
		for provider in ("Messenger", "Webchat"):
			control = "Ours" if provider == "Messenger" else "Not Applicable"
			self.assertEqual(
				self.refusal(
					"read", provider=provider, provider_control=control, last_customer_message_at=old
				),
				"outside_window",
			)
			self.assertEqual(
				self.refusal(
					"read", provider=provider, provider_control=control, last_customer_message_at=None
				),
				"outside_window",
			)
		# WhatsApp answers the exact message, whose own time is checked when it is found.
		self.assertIsNone(self.refusal("read", last_customer_message_at=None))

	def test_the_api_channel_has_no_signals(self):
		self.assertEqual(self.refusal("read", provider="API"), "channel_without_signals")


if __name__ == "__main__":
	unittest.main()
