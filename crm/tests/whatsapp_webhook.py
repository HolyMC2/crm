"""Meta's own webhook examples on a site: signed, received by the endpoint and read by the worker, with Graph faked."""

import copy
import json
import time
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

import frappe
from frappe.tests import IntegrationTestCase
from frappe_whatsapp import identity, webhook_receipts
from frappe_whatsapp.frappe_whatsapp.tests.fakes import Response
from frappe_whatsapp.utils import signature, webhook

from crm.api import conversation_threads as threads
from crm.api import conversations as control
from crm.api import outbox

EXAMPLES = json.loads(
	(Path(identity.__file__).parent / "frappe_whatsapp/tests/fixtures/username_webhooks.json").read_text()
)
SHEENA = "US.13491208655302741918"
NUMBER = "16505551234"
PHONE_ID = "106540352242922"
SECRET = "fictional-app-secret"


class WebhookCase(IntegrationTestCase):
	def setUp(self):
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
