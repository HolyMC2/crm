"""Customers whose WhatsApp hides their number: received, listed, answered and kept as one person (crm.whatsapp_peer)."""

import copy
import json
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

import frappe
from frappe.tests import IntegrationTestCase

from crm import whatsapp_peer
from crm.api import conversation_threads as threads
from crm.api import conversations as control
from crm.api import outbox, outbox_bridge, whatsapp, whatsapp_contacts, whatsapp_number
from crm.permissions import whatsapp_read

try:
	from frappe_whatsapp import identity, webhook_receipts, window
	from frappe_whatsapp.frappe_whatsapp.tests.fakes import Response
	from frappe_whatsapp.utils import signature, webhook
except ImportError:
	identity = webhook_receipts = window = Response = signature = webhook = None

_EXAMPLES_PATH = (
	Path(identity.__file__).parent / "frappe_whatsapp/tests/fixtures/username_webhooks.json"
	if identity is not None
	else None
)
EXAMPLES = json.loads(_EXAMPLES_PATH.read_text()) if _EXAMPLES_PATH and _EXAMPLES_PATH.is_file() else {}
SHEENA = "US.13491208655302741918"
NUMBER = "16505551234"
PHONE_ID = "106540352242922"
SECRET = "fictional-app-secret"


@unittest.skipUnless(
	identity is not None and bool(EXAMPLES),
	"this site's frappe_whatsapp predates WhatsApp user ids (7eb977acf)",
)
class WebhookCase(IntegrationTestCase):
	def setUp(self):
		if not identity.ready():
			self.skipTest("this site's WhatsApp Message table lacks wa_user_id")
		super().setUp()
		point = "hidden_number_" + uuid4().hex
		frappe.db.savepoint(point)
		self.addCleanup(frappe.db.rollback, save_point=point)
		self.addCleanup(frappe.set_user, "Administrator")
		frappe.set_user("Administrator")
		callbacks = list(frappe.db.after_commit._functions)
		self.addCleanup(lambda: frappe.db.after_commit._functions.extend(callbacks))
		self.addCleanup(frappe.db.after_commit._functions.clear)
		self.account = frappe.get_doc(
			{
				"doctype": "WhatsApp Account",
				"account_name": "Hidden " + uuid4().hex[:8],
				"phone_id": PHONE_ID,
				"business_id": "102290129340398",
				"app_id": "9900001",
				"app_secret": SECRET,
				"token": "fictional-token",
				"status": "Active",
				"mode": "Live",
				"version": "v25.0",
				"url": "https://graph.facebook.com",
			}
		).insert(ignore_permissions=True)
		self.jobs, self.sent = [], []
		rollback = frappe.db.rollback
		self.enterContext(patch.object(frappe.db, "commit"))
		self.enterContext(
			patch.object(
				frappe.db,
				"rollback",
				side_effect=lambda **kw: rollback(**kw) if kw.get("save_point") else None,
			)
		)
		self.enterContext(
			patch.object(frappe, "enqueue", side_effect=lambda *a, **kw: self.jobs.append((a, kw)))
		)
		self.enterContext(patch.object(frappe, "publish_realtime"))
		self.enterContext(patch("frappe_whatsapp.transport.requests.request", side_effect=self.graph))
		self.enterContext(
			patch("requests.sessions.Session.request", side_effect=AssertionError("No other network"))
		)

	def graph(self, method, url, **kwargs):
		"""Graph's documented answer to a message: the recipient echoed under the name it was given."""
		body = json.loads(kwargs["data"])
		self.sent.append(body)
		contact = (
			{"input": body["recipient"], "user_id": body["recipient"]}
			if "recipient" in body
			else {"input": body["to"], "wa_id": body["to"]}
		)
		return Response(
			payload={
				"messaging_product": "whatsapp",
				"contacts": [contact],
				"messages": [{"id": "wamid.sent-" + uuid4().hex}],
			}
		)

	def example(self, name, **message):
		"""One of the examples, said now, with its own message id."""
		body = copy.deepcopy(EXAMPLES[name])
		value = body["entry"][0]["changes"][0]["value"]
		item = (value.get("messages") or value.get("statuses") or value.get("message_echoes"))[0]
		item.update(id="wamid." + uuid4().hex, timestamp=str(int(time.time()) - 5))
		item.update(message)
		return body

	def receive(self, body, state="Processed"):
		"""Post the signed envelope as Meta does and run its worker; the receipt."""
		raw = json.dumps(body).encode()
		request = SimpleNamespace(
			method="POST",
			get_data=lambda: raw,
			headers={"X-Hub-Signature-256": signature.expected_signature(SECRET, raw)},
		)
		with patch.object(frappe, "request", request):
			(name,) = webhook.post()
		errors = []
		consume = webhook_receipts._consumer

		def watched(row):
			try:
				return consume(row)
			except Exception:
				errors.append(frappe.get_traceback())
				raise

		with patch.object(frappe, "request", None), patch.object(webhook_receipts, "_consumer", watched):
			webhook_receipts.run_receipt(name)
		receipt = frappe.get_doc(webhook_receipts.DOCTYPE, name)
		self.assertEqual(receipt.state, state, "\n".join([receipt.reason_code or "", *errors]))
		return receipt

	def write(self, name="incoming_username_only", text=None, **message):
		"""A customer's message by example; its row."""
		body = self.example(name, **({"text": {"body": text}} if text else {}), **message)
		self.receive(body)
		mid = body["entry"][0]["changes"][0]["value"]["messages"][0]["id"]
		return frappe.get_doc("WhatsApp Message", {"message_id": mid})

	def run_jobs(self, method):
		"""Run the queued jobs of one method, as its worker would."""
		mine = [job for job in self.jobs if job[0] and job[0][0] == method]
		self.jobs = [job for job in self.jobs if job not in mine]
		skip = {"queue", "enqueue_after_commit", "job_id", "deduplicate", "timeout", "at_front"}
		for args, kwargs in mine:
			frappe.get_attr(args[0])(**{k: v for k, v in kwargs.items() if k not in skip})
		return len(mine)

	def threads(self):
		return threads.list_threads("WhatsApp", PHONE_ID)["items"]

	def take(self, peer=SHEENA):
		doc = control._load(threads.open_thread("WhatsApp", PHONE_ID, peer)["name"])
		if not doc.human_owner:
			control.apply_control(doc.name, "take", doc.generation, uuid4().hex)
		return control._load(doc.name)

	def dispatch(self, intent):
		with patch.object(frappe, "request", None):
			outbox.dispatch_intent(intent)
		return outbox._load(intent)

	def reply(self, text="Sí, en azul", peer=SHEENA):
		talk = self.take(peer)
		queued = outbox.queue_message(talk.name, talk.generation, uuid4().hex, {"type": "text", "text": text})
		return self.dispatch(queued["name"])


class TestReceived(WebhookCase):
	def test_the_message_is_kept_and_listed_with_the_name_whatsapp_gives(self):
		row = self.write()
		self.assertEqual((row.get("from") or "", row.wa_user_id), ("", SHEENA))
		(thread,) = self.threads()
		self.assertEqual(
			(thread["display_name"], thread["phone"], thread["number_hidden"], thread["preview"]),
			("Sheena Nelson", None, True, "Does it come in another color?"),
		)
		opened = threads.open_thread("WhatsApp", PHONE_ID, thread["peer_id"])
		history = threads.get_history(opened["name"])
		self.assertEqual([m["content"] for m in history["messages"]], ["Does it come in another color?"])

	def test_the_messages_already_refused_can_be_brought_back(self):
		body = self.example("incoming_username_only")
		name = self.receive(body).name
		mid = body["entry"][0]["changes"][0]["value"]["messages"][0]["id"]
		frappe.db.delete("WhatsApp Message", {"message_id": mid})
		refused = {
			"state": "Failed",
			"attempts": webhook_receipts.MAX_ATTEMPTS,
			"reason_code": "customer_activity_receipt_invalid",
		}
		frappe.db.set_value(webhook_receipts.DOCTYPE, name, refused)
		self.assertEqual(webhook_receipts.retry_hidden_senders(), 1)
		self.assertEqual(webhook_receipts.retry_hidden_senders(), 0)
		with patch.object(frappe, "request", None):
			webhook_receipts.run_receipt(name)
		self.assertTrue(frappe.db.exists("WhatsApp Message", {"message_id": mid, "wa_user_id": SHEENA}))

	def test_a_person_without_the_name_is_not_called_by_their_id(self):
		body = self.example("incoming_username_only")
		body["entry"][0]["changes"][0]["value"]["contacts"] = []
		self.receive(body)
		self.assertNotIn("1349", self.threads()[0]["display_name"])

	def test_no_phone_field_ever_holds_the_id(self):
		self.write()
		self.reply()
		for doctype, fields in (
			("WhatsApp Message", ("from", "to")),
			("WhatsApp Profiles", ("number",)),
			("WhatsApp User ID", ("phone",)),
			("Contact Phone", ("phone",)),
		):
			for field in fields:
				self.assertEqual(
					frappe.get_all(doctype, {field: ["like", "%13491208655302741918%"]}), [], doctype
				)

	def test_who_may_not_read_the_chats_does_not_read_these(self):
		row = self.write()
		self.assertTrue(whatsapp_read.can_read_message(row.name, "Administrator"))
		self.assertFalse(whatsapp_read.can_read_message(row.name, "Guest"))
		self.assertIn(row.name, whatsapp_read.message_query("Administrator").run(pluck=True))
		self.assertEqual(whatsapp_read.message_query("Guest").run(pluck=True), [])

	def test_a_notice_from_before_user_ids_is_as_it_was(self):
		row = self.write("incoming_before_user_ids")
		self.assertEqual((row.get("from"), row.wa_user_id, row.profile_name), (NUMBER, None, "Sheena Nelson"))
		self.assertEqual(self.threads()[0]["phone"], NUMBER)
		self.assertEqual(frappe.db.count("WhatsApp User ID"), 0)
		self.reply(peer=NUMBER)
		self.assertEqual((self.sent[0]["to"], "recipient" in self.sent[0]), (NUMBER, False))


class TestAnswered(WebhookCase):
	def test_a_person_answers_and_sees_it_delivered(self):
		self.write()
		sent = self.reply()
		self.assertEqual(sent.state, "Accepted", sent.reason_code)
		self.assertEqual(self.sent[0]["recipient"], SHEENA)
		self.assertNotIn("to", self.sent[0])
		self.receive(self.example("delivered_to_user_id", id=sent.provider_message_id))
		self.assertEqual(outbox._load(sent.name).state, "Delivered")
		out = frappe.get_doc("WhatsApp Message", {"message_id": sent.provider_message_id})
		self.assertEqual((out.to or "", out.wa_user_id, out.status), ("", SHEENA, "delivered"))

	def test_the_window_is_theirs_and_closes(self):
		self.write()
		self.assertTrue(window.is_open(self.account.name, SHEENA, exact=True).open)
		self.assertFalse(window.is_open(self.account.name, "US.1", exact=True).open)
		with patch.object(window.time, "time", return_value=window.time.time() + 25 * 3600):
			self.assertFalse(window.is_open(self.account.name, SHEENA, exact=True).open)

	def test_from_their_lead_without_a_number(self):
		self.write()
		lead = frappe.get_doc({"doctype": "CRM Lead", "first_name": "Sheena"}).insert()
		frappe.db.set_value(
			"WhatsApp Message",
			{"wa_user_id": SHEENA},
			{"reference_doctype": "CRM Lead", "reference_name": lead.name},
		)
		again = self.write(text="Still there?")
		self.assertEqual((again.reference_doctype, again.reference_name), ("CRM Lead", lead.name))
		(tab,) = whatsapp_contacts.list_numbers("CRM Lead", lead.name)
		self.assertEqual(
			(tab["name"], tab["phone"], tab["phone_display"], tab["number_hidden"], tab["session_open"]),
			("Sheena Nelson", SHEENA, None, True, True),
		)
		with patch("frappe_whatsapp.transport.requests.request", side_effect=self.graph):
			name = whatsapp.create_whatsapp_message(
				"CRM Lead", lead.name, "Sí", tab["phone"], "", "", whatsapp_account=self.account.name
			)
		row = frappe.get_doc("WhatsApp Message", name)
		self.assertEqual((row.to or "", row.wa_user_id), ("", SHEENA))
		self.assertEqual(self.sent[-1]["recipient"], SHEENA)

	def test_the_bots_words_and_cards_go_to_the_same_person(self):
		self.write()
		talk = self.take()
		for message in (
			{"type": "text", "text": "Sí"},
			{"type": "card", "title": "Funda", "detail": "Azul"},
		):
			frozen = json.loads(outbox.bot_payload(message, talk))
			self.assertEqual(frozen["recipient"], SHEENA)
			self.assertNotIn("to", frozen)

	def test_an_answer_from_the_shops_phone_is_in_the_chat(self):
		self.write()
		talk = self.take()
		self.receive(self.example("echo_username_only"))
		out = frappe.get_doc("WhatsApp Message", {"type": "Outgoing", "wa_user_id": SHEENA})
		self.assertEqual((out.to or "", out.message), ("", "Yes, in blue"))
		# somebody answered from the phone: nobody here holds the conversation now
		self.assertIsNone(control._load(talk.name).human_owner)


class TestOnePerson(WebhookCase):
	def talks(self):
		return frappe.get_all(control.DOCTYPE, {"account_id": PHONE_ID}, pluck="peer_id")

	def test_sharing_the_number_keeps_the_conversation(self):
		first = self.write()
		talk = self.take()
		self.write("number_shared")
		self.assertEqual(whatsapp_peer.phone_of(PHONE_ID, SHEENA), NUMBER)
		self.assertEqual(frappe.db.get_value("WhatsApp Message", first.name, "from"), NUMBER)
		# Meta names them by number from now on, and a legacy send may too.
		later = self.write("incoming_with_number", text="Thanks")
		plain = self.write("incoming_before_user_ids", text="One more")
		self.assertEqual({later.get("from"), plain.get("from")}, {NUMBER})
		(thread,) = self.threads()
		self.assertEqual(
			(thread["name"], thread["phone"], thread["number_hidden"], thread["preview"]),
			(talk.name, NUMBER, False, "One more"),
		)
		self.assertEqual(len(threads.get_history(talk.name)["messages"]), 4)
		self.assertEqual(outbox_bridge.governing_conversation(self.account, NUMBER), talk.name)
		self.assertEqual(threads.open_thread("WhatsApp", PHONE_ID, NUMBER)["name"], talk.name)
		self.assertEqual(self.talks(), [SHEENA])
		self.assertEqual(self.reply().state, "Accepted")

	def test_a_known_customer_who_starts_hiding_it_stays_in_their_chat(self):
		self.write("incoming_with_number")
		talk = self.take(NUMBER)
		hidden = self.write(text="It is me again")
		self.assertEqual((hidden.get("from"), hidden.wa_user_id), (NUMBER, SHEENA))
		self.assertEqual(self.talks(), [NUMBER])
		(thread,) = self.threads()
		self.assertEqual((thread["name"], thread["preview"]), (talk.name, "It is me again"))
		# Only the notice that names them by id is recent: the window is open all the same.
		frappe.db.sql(
			"""UPDATE `tabMeta Webhook Receipt` SET state='Failed'
			WHERE account_id=%s AND payload LIKE %s""",
			(PHONE_ID, '%"from":"%'),
		)
		sent = self.reply(peer=NUMBER)
		self.assertEqual((sent.state, self.sent[-1]["to"]), ("Accepted", NUMBER), sent.reason_code)

	def test_two_conversations_of_one_customer_become_one(self):
		self.write("incoming_before_user_ids", text="Hace un año")
		earlier = self.take(NUMBER)
		self.write()
		talk = self.take()
		self.assertNotEqual(earlier.name, talk.name)
		self.write("number_shared")
		self.assertEqual(self.run_jobs("crm.whatsapp_peer.close_earlier"), 1)
		self.assertEqual(control._load(earlier.name).control_state, "Closed")
		(thread,) = self.threads()
		self.assertEqual((thread["name"], thread["human_owner"]), (talk.name, "Administrator"))
		self.assertEqual(threads.get_history(talk.name)["messages"][0]["content"], "Hace un año")

	def test_an_app_that_fails_does_not_cost_the_message(self):
		self.write()
		with patch.object(whatsapp_peer, "on_number_known", side_effect=RuntimeError("fictional")):
			row = self.write("number_shared")
		self.assertEqual((row.get("from"), row.message), (NUMBER, "+1 650-555-1234"))

	def test_the_kept_notices_teach_the_ids_too(self):
		from frappe_whatsapp.patches import remember_user_ids

		self.write("incoming_with_number")
		sent = self.reply(peer=NUMBER)
		self.receive(self.example("delivered_to_phone", id=sent.provider_message_id))
		frappe.db.delete("WhatsApp User ID")
		for _run in range(2):
			remember_user_ids.execute()
			(row,) = frappe.get_all("WhatsApp User ID", fields=["user_id", "phone", "profile_name"])
			self.assertEqual((row.user_id, row.phone, row.profile_name), (SHEENA, NUMBER, "Sheena Nelson"))
		self.assertEqual(self.write().get("from"), NUMBER)

	def test_a_delivery_teaches_the_id_before_they_ever_hide_it(self):
		self.write("incoming_before_user_ids")
		sent = self.reply(peer=NUMBER)
		self.receive(self.example("delivered_to_phone", id=sent.provider_message_id))
		self.assertEqual(self.write().get("from"), NUMBER)
		self.assertEqual(self.talks(), [NUMBER])

	def test_somebody_elses_card_does_not_make_them_that_person(self):
		self.write()
		row = self.write("card_shared")
		self.assertEqual((row.get("from") or "", row.message), ("", "Pablo M. · +1 650-555-9999"))
		self.assertEqual(whatsapp_peer.phone_of(PHONE_ID, SHEENA), "")

	def test_an_id_that_ends_like_a_number_is_another_person(self):
		other = "52" + SHEENA[-10:]
		self.write()
		self.write("incoming_before_user_ids", text="Soy otra persona", **{"from": other})
		self.assertEqual(
			{t["preview"] for t in self.threads()}, {"Does it come in another color?", "Soy otra persona"}
		)
		for peer in (other, SHEENA):
			self.assertEqual(len(threads.get_history(self.take(peer).name)["messages"]), 1)
		self.assertIsNone(outbox_bridge.governing_conversation(self.account, "521" + SHEENA[-10:]))

	def test_the_lead_made_for_them_gets_the_number(self):
		self.write()
		lead = frappe.get_doc({"doctype": "CRM Lead", "first_name": "Sheena"}).insert()
		frappe.db.set_value(
			"WhatsApp Message",
			{"wa_user_id": SHEENA},
			{"reference_doctype": "CRM Lead", "reference_name": lead.name},
		)
		self.write("number_shared")
		self.assertEqual(self.run_jobs("crm.whatsapp_peer.record_number"), 1)
		self.assertEqual(frappe.db.get_value("CRM Lead", lead.name, "mobile_no"), "+" + NUMBER)
		self.assertEqual(self.write("incoming_with_number").reference_name, lead.name)

	def test_a_chat_filed_nowhere_goes_to_the_customer_who_has_that_number(self):
		lead = frappe.get_doc(
			{"doctype": "CRM Lead", "first_name": "Sheena", "mobile_no": "+52 669 123 4567"}
		).insert()
		first = self.write()
		self.assertFalse(first.reference_name)
		# a real numbering plan: the shop's number has no «1», WhatsApp's id does
		card = [
			{
				"origin": "contact_request",
				"phones": [{"phone": "+52 1 669 123 4567", "wa_id": "5216691234567"}],
			}
		]
		self.write("number_shared", contacts=card)
		self.assertEqual(frappe.db.get_value("WhatsApp Message", first.name, "reference_name"), lead.name)

	def test_a_changed_number_keeps_the_lead(self):
		self.write()
		lead = frappe.get_doc({"doctype": "CRM Lead", "first_name": "Sheena"}).insert()
		frappe.db.set_value(
			"WhatsApp Message",
			{"wa_user_id": SHEENA},
			{"reference_doctype": "CRM Lead", "reference_name": lead.name},
		)
		self.receive(self.example("user_id_changed"))
		body = self.example("incoming_username_only", from_user_id="US.99991208655302741918")
		self.receive(body)
		row = frappe.get_doc("WhatsApp Message", {"wa_user_id": "US.99991208655302741918"})
		self.assertEqual(row.reference_name, lead.name)


class TestAskNumber(WebhookCase):
	def test_whatsapps_own_question_goes_once(self):
		self.write()
		request = uuid4().hex
		queued = whatsapp_number.ask(SHEENA, request)
		self.assertEqual(self.dispatch(queued["name"]).state, "Accepted")
		self.assertEqual(self.sent[0]["recipient"], SHEENA)
		self.assertEqual(self.sent[0]["interactive"]["type"], "request_contact_info")
		self.assertEqual(self.sent[0]["interactive"]["action"], {"name": "request_contact_info"})
		self.assertEqual(whatsapp_number.ask(SHEENA, request)["name"], queued["name"])

	def test_it_is_refused_when_it_makes_no_sense(self):
		for customer in (NUMBER, "US.1"):
			with self.assertRaises((frappe.ValidationError, frappe.PermissionError)):
				whatsapp_number.ask(customer, uuid4().hex)
		self.write()
		self.write("number_shared")
		with self.assertRaises(frappe.ValidationError):
			whatsapp_number.ask(SHEENA, uuid4().hex)
