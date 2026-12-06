"""SQL/native gateway integration. No live requests and no committed fixtures.

Transcript producers to governed customers go through the native outbox.

Fictional accounts, users and rows; no request leaves the process and nothing
is committed (inherits the outbox suite's guards).

Product cards on Bot intents (outbox_media): frozen per provider, every URL the shop's
own, rechecked before every dispatch, sent through the exact native transport body.

Same fixtures as test_outbox (no live requests, no committed fixtures). Only the
`test_outbox_card_*` cases are this module's own. The pinned run's own grant
(bot_dispatch_reason, the producer's) and its control generation are replaced: they
are the customer adapter's tests; here the outbox's card rules are the subject.

A transcript's producer parks its send until its own window opens (Cobranza's
reminder hours) instead of refusing it.

Fictional accounts, users and rows; no request leaves the process and nothing
is committed (inherits the outbox suite's guards).

Signed receipt to actual native intent: monotonic SQL delivery evidence.

Current SQL/fence guards; all fixtures roll back and every HTTP is doubled.

Transcript hints reach only recipients who can currently read the message.

Budget holds of Bot intents that can never be sent (outbox.release_dead_reservations).

Same fixtures as test_outbox (no live requests, no committed fixtures). Only the
`test_outbox_reservation_*` cases are this module's own; run them with --test.
Ledger rows are written the way Doco's bot_budget.reserve writes them (db_insert):
their controllers refuse every other insert.

Core Webchat ownership, staff broker and atomic local outbox SQL integration.

Visitor protocol tests live separately. These fixtures use its private storage
service directly; worker checkpoints use SQL savepoints and final fixture rollback.
"""

import io
import json
import secrets
import time
import unittest
from contextlib import contextmanager, nullcontext
from datetime import timedelta
from types import SimpleNamespace
from typing import ClassVar
from unittest.mock import patch
from uuid import uuid4

import frappe
from frappe.utils import get_datetime, now_datetime
from frappe_whatsapp.utils import signature, webhook

from crm.api import conversation_threads as threads
from crm.api import conversations as control
from crm.api import outbox, webchat
from crm.api import outbox as api
from crm.api import outbox_bridge as bridge
from crm.api import outbox_delivery as delivery
from crm.api import outbox_legacy as legacy
from crm.api import outbox_media as media
from crm.api.outbox_bridge import _publish
from crm.tests import test_conversations


class TestOutbox(test_conversations.TestConversations):
	def setUp(self):
		super().setUp()
		if not self._testMethodName.startswith("test_outbox_"):
			return
		# Worker commits are observed by individual tests, but must not persist fixtures.
		self.enterContext(patch.object(frappe.db, "commit"))
		self.enterContext(patch.object(frappe.local, "conf", frappe._dict(frappe.conf)))
		frappe.conf.maintenance_mode = 0
		frappe.db.set_value(
			"WhatsApp Account",
			self.account.name,
			{"mode": "Live", "app_id": "9800001", "business_id": "9800002"},
		)
		self.command()
		self.inbound()

	def inbound(
		self, *, timestamp=None, account=None, peer=None, app="9800001", kind="message", state="Processed"
	):
		from frappe_whatsapp.webhook_receipts import record_events

		timestamp = int(time.time()) - 10 if timestamp is None else timestamp
		name = record_events(
			[
				{
					"provider": "WhatsApp",
					"account_id": account or self.account_id,
					"app_id": app,
					"event_type": kind,
					"event_id": uuid4().hex,
					"payload": {
						"change": {
							"value": {"messages": [{"from": peer or self.peer, "timestamp": str(timestamp)}]}
						}
					},
				}
			]
		)[0]
		frappe.db.set_value("Meta Webhook Receipt", name, "state", state)
		return name

	def queue(self, text="Fictional manual reply", request_id=None, generation=2):
		return api.queue_message(
			self.doc.name, generation, request_id or uuid4().hex, {"type": "text", "text": text}
		)

	def worker(self, name):
		# This SQL suite models transaction checkpoints; the process proof uses real rollback/commit.
		with patch.object(frappe.db, "rollback"):
			api.dispatch_intent(name)

	def dispatch(self, name, result=None):
		with patch.object(
			api,
			"_gateway",
			return_value=result or {"state": "Accepted", "provider_message_id": "wamid.fictional"},
		) as send:
			self.worker(name)
		return api._load(name), send

	def test_outbox_exact_replay_after_lost_response_and_new_owner(self):
		request = uuid4().hex
		first = self.queue(request_id=request)
		self.command("transfer", 2, owner=self.users["two"])
		replay = self.queue(request_id=request)
		self.assertEqual(first["name"], replay["name"])
		self.assertEqual(frappe.db.count(api.DOCTYPE, {"conversation": self.doc.name}), 1)
		with self.assertRaises(frappe.ValidationError):
			self.queue("Changed", request_id=request)

	def test_outbox_requires_owner_and_exact_generation(self):
		with self.assertRaises(frappe.TimestampMismatchError):
			self.queue(generation=1)
		frappe.set_user(self.users["two"])
		with self.assertRaises(frappe.PermissionError):
			self.queue()

	def test_outbox_takeover_cancels_before_transport(self):
		name = self.queue()["name"]
		self.command("transfer", 2, owner=self.users["two"])
		doc, send = self.dispatch(name)
		self.assertEqual((doc.state, doc.reason_code), ("Cancelled", "conversation_changed"))
		send.assert_not_called()

	def test_outbox_role_and_account_revocation_block(self):
		name = self.queue()["name"]
		frappe.db.set_value("User", self.users["one"], "enabled", 0)
		doc, send = self.dispatch(name)
		self.assertEqual((doc.state, doc.reason_code), ("Blocked", "authority_revoked"))
		send.assert_not_called()

	def test_outbox_app_reconfiguration_cannot_redirect_pending_reply(self):
		name = self.queue()["name"]
		frappe.db.set_value("WhatsApp Account", self.account.name, "app_id", "9800999")
		self.inbound(app="9800999")
		doc, send = self.dispatch(name)
		self.assertEqual((doc.state, doc.reason_code), ("Blocked", "account_configuration_changed"))
		send.assert_not_called()

	def test_outbox_submitting_committed_before_exact_native_gateway(self):
		name = self.queue()["name"]
		from frappe_whatsapp import native_outbox

		commits = []

		def checkpoint():
			commits.append(frappe.db.get_value(api.DOCTYPE, name, "state"))

		def provider(intent, payload):
			self.assertEqual(commits, ["Claimed", "Submitting"])
			api.require_dispatch(name, "WhatsApp", self.account_id, self.peer, payload=payload)
			self.assertEqual(payload["to"], self.peer)
			with self.assertRaises(frappe.PermissionError):
				api.require_dispatch(
					name,
					"WhatsApp",
					self.account_id,
					self.peer,
					payload={**payload, "text": {"body": "substituted"}},
				)
			return {"state": "Accepted", "provider_message_id": "wamid.frozen"}

		with (
			patch.object(frappe.db, "commit", side_effect=checkpoint),
			patch.object(native_outbox, "send_frozen", side_effect=provider),
		):
			self.worker(name)
		self.assertEqual(commits, ["Claimed", "Submitting", "Accepted"])
		self.assertIsNone(api._dispatch.get())
		doc = api._load(name)
		self.assertEqual(doc.provider_message_id, "wamid.frozen")
		with self.assertRaises(frappe.PermissionError):
			api.require_dispatch(
				name, "WhatsApp", self.account_id, self.peer, payload=json.loads(doc.payload)
			)

	def test_outbox_unknown_timeout_never_retries(self):
		name = self.queue()["name"]
		doc, send = self.dispatch(name, {"state": "Unknown", "reason_code": "provider_response_uncertain"})
		self.assertEqual(doc.state, "Unknown")
		with patch.object(api, "_gateway") as second:
			self.worker(name)
			second.assert_not_called()
		with self.assertRaises(frappe.ValidationError):
			api.retry_intent(name)
		self.assertFalse(api.get_intent(name)["can_retry"])

	def test_outbox_real_gateway_and_core_guard_share_exact_transport_body(self):
		from frappe.utils.password import set_encrypted_password
		from frappe_whatsapp import transport

		set_encrypted_password(
			"WhatsApp Account", self.account.name, "fictional-test-token", fieldname="token"
		)
		frappe.db.set_value("WhatsApp Account", self.account.name, "version", "v23.0")
		name = self.queue()["name"]
		body = api._canonical(
			{
				"messaging_product": "whatsapp",
				"contacts": [{"input": self.peer, "wa_id": self.peer}],
				"messages": [{"id": "wamid.actual-chain-double"}],
			}
		).encode()

		class Response:
			status_code = 200
			headers: ClassVar[dict[str, str]] = {
				"Content-Type": "application/json",
				"Content-Length": str(len(body)),
			}

			def iter_content(self, chunk_size):
				yield body

			def close(self):
				pass

		with patch.object(transport, "raw", return_value=Response()) as http:
			self.worker(name)
		doc = api._load(name)
		self.assertEqual((doc.state, doc.provider_message_id), ("Accepted", "wamid.actual-chain-double"))
		http.assert_called_once()
		self.assertEqual(http.call_args.kwargs["data"], doc.payload.encode())
		self.assertEqual(
			http.call_args.args[2], f"https://graph.facebook.com/v23.0/{self.account_id}/messages"
		)
		self.assertFalse(http.call_args.kwargs["allow_redirects"])

	def test_outbox_expired_submission_recovers_unknown_without_send(self):
		name = self.queue()["name"]
		frappe.db.set_value(
			api.DOCTYPE,
			name,
			{
				"state": "Submitting",
				"attempts": 1,
				"lease_until": now_datetime() - timedelta(seconds=1),
				"state_log": api._canonical(
					[{"state": "Submitting", "at": str(now_datetime()), "reason": ""}]
				),
			},
		)
		doc, send = self.dispatch(name)
		self.assertEqual((doc.state, doc.reason_code, doc.attempts), ("Unknown", "submission_interrupted", 1))
		send.assert_not_called()

	def test_outbox_expired_claim_reclaimed_once(self):
		name = self.queue()["name"]
		frappe.db.set_value(
			api.DOCTYPE,
			name,
			{
				"state": "Claimed",
				"attempts": 1,
				"lease_until": now_datetime() - timedelta(seconds=1),
				"state_log": api._canonical([{"state": "Claimed", "at": str(now_datetime()), "reason": ""}]),
			},
		)
		doc, send = self.dispatch(name)
		self.assertEqual((doc.state, doc.attempts), ("Accepted", 2))
		send.assert_called_once()

	def test_outbox_current_claim_cannot_be_stolen(self):
		name = self.queue()["name"]
		frappe.db.set_value(
			api.DOCTYPE,
			name,
			{"state": "Claimed", "attempts": 1, "lease_until": now_datetime() + timedelta(minutes=1)},
		)
		doc, send = self.dispatch(name)
		self.assertEqual((doc.state, doc.attempts), ("Claimed", 1))
		send.assert_not_called()

	def test_outbox_definitive_rejection_manual_retry_keeps_identity(self):
		name = self.queue()["name"]
		doc, _ = self.dispatch(name, {"state": "Failed", "reason_code": "provider_rejected"})
		self.assertEqual(doc.state, "Failed")
		self.assertEqual(api.retry_intent(name)["name"], name)
		self.assertEqual(api.retry_intent(name)["state"], "Queued")
		doc, _ = self.dispatch(name)
		self.assertEqual((doc.state, doc.attempts), ("Accepted", 2))

	def test_outbox_malformed_success_is_unknown(self):
		name = self.queue()["name"]
		doc, _ = self.dispatch(name, {"state": "Accepted", "provider_message_id": "demo-fake"})
		self.assertEqual(doc.state, "Unknown")

	def test_outbox_provider_identity_cannot_belong_to_two_intents(self):
		first, _ = self.dispatch(self.queue()["name"])
		second, send = self.dispatch(self.queue("Another fictional reply")["name"])
		self.assertEqual(
			(second.state, second.reason_code, second.provider_message_id),
			("Unknown", "provider_identity_conflict", None),
		)
		self.assertEqual(api._load(first.name).state, "Accepted")
		self.assertEqual(
			first.provider_message_key,
			api._hash([first.provider, first.account_id, first.provider_message_id]),
		)
		self.assertFalse(api.get_intent(second.name)["can_retry"])
		self.worker(second.name)
		send.assert_called_once()

	def test_outbox_older_provider_identity_is_also_reserved(self):
		first, _ = self.dispatch(self.queue()["name"])
		# Additive rollout: a pre-column Accepted row still reserves its ID.
		frappe.db.set_value(api.DOCTYPE, first.name, "provider_message_key", None)
		second, _ = self.dispatch(self.queue()["name"])
		self.assertEqual((second.state, second.reason_code), ("Unknown", "provider_identity_conflict"))

	def test_outbox_unique_provider_key_and_synthetic_success_hold(self):
		indexes = frappe.db.sql("SHOW INDEX FROM `tabCRM Outbound Intent`", as_dict=True)
		self.assertTrue(
			any(row.Column_name == "provider_message_key" and row.Non_unique == 0 for row in indexes)
		)
		doc, _ = self.dispatch(
			self.queue()["name"], {"state": "Accepted", "provider_message_id": "wamid.demo-fake"}
		)
		self.assertEqual(doc.state, "Unknown")

	def test_outbox_cancel_idempotent_and_no_transport(self):
		name = self.queue()["name"]
		self.assertEqual(api.cancel_intent(name)["state"], "Cancelled")
		self.assertEqual(api.cancel_intent(name)["state"], "Cancelled")
		_, send = self.dispatch(name)
		send.assert_not_called()

	def test_outbox_window_rejects_stale_future_wrong_account_and_pending(self):
		frappe.db.set_value(
			"Meta Webhook Receipt",
			{"account_id": self.account_id, "event_type": "message"},
			"state",
			"Ignored",
		)
		now = int(time.time())
		self.inbound(timestamp=now - 86401)
		self.inbound(timestamp=now + 10)
		self.inbound(account=self.account_id + "1")
		self.inbound(peer=self.peer + "1")
		self.inbound(app="9800999")
		self.inbound(kind="history")
		self.inbound(state="Pending")
		name = self.queue()["name"]
		doc, send = self.dispatch(name)
		self.assertEqual((doc.state, doc.reason_code), ("Blocked", "customer_window_unverified"))
		send.assert_not_called()
		self.inbound()
		self.assertEqual(api.retry_intent(name)["state"], "Queued")

	def test_outbox_explicit_suppression_blocks_service_reply(self):
		if not frappe.db.exists("DocType", "Marketing Suppression"):
			self.skipTest("Optional marketing not installed")
		frappe.get_doc(
			{
				"doctype": "Marketing Suppression",
				"party": "+52 1 555 010 0999",
				"party_type": "Phone",
				"channel": "All",
				"reason": "Manual",
			}
		).insert(ignore_permissions=True)
		name = self.queue()["name"]
		doc, send = self.dispatch(name)
		self.assertEqual(doc.reason_code, "recipient_suppressed")
		send.assert_not_called()

	def test_outbox_generic_and_immutable_fields_denied(self):
		name = self.queue()["name"]
		doc = api._load(name)
		doc.payload = "{}"
		with self.assertRaises(frappe.PermissionError):
			doc.save(ignore_permissions=True)
		api._mark(doc)
		with self.assertRaises(frappe.ValidationError):
			doc.save(ignore_permissions=True)
		with self.assertRaises(frappe.PermissionError):
			frappe.delete_doc(api.DOCTYPE, name, ignore_permissions=True)
		with self.assertRaises(frappe.PermissionError):
			frappe.get_list(api.DOCTYPE)

	def test_outbox_sweeper_recovers_committed_unenqueued(self):
		name = self.queue()["name"]
		with patch.object(api, "_enqueue") as enqueue:
			api.recover_intents()
		self.assertIn(name, enqueue.call_args.args[0])
		self.assertEqual(api._load(name).state, "Queued")

	def test_outbox_automation_and_http_dispatch_remain_closed(self):
		self.assertFalse(api.automation_ready("WhatsApp"))
		name = self.queue()["name"]
		with (
			patch.object(frappe.local, "request", object(), create=True),
			self.assertRaises(frappe.PermissionError),
		):
			self.worker(name)
		with self.receipt_context("not-an-authority"), self.assertRaises(frappe.PermissionError):
			self.worker(name)

	def test_outbox_private_projection_and_keyset_history(self):
		names = [self.queue()["name"] for _ in range(3)]
		first = api.list_intents(self.doc.name, limit=2)
		second = api.list_intents(self.doc.name, limit=2, before=first[-1]["name"])
		self.assertEqual({r["name"] for r in first + second}, set(names))
		self.assertFalse(set(first[0]) & {"payload", "claim_token", "state_log", "account_id", "peer_id"})


GUARD_CALLS = []


def _needs_window(case):
	"""The 52/521 alias and window predicate ship with frappe_whatsapp.window."""
	try:
		import frappe_whatsapp.window
	except ImportError:
		case.skipTest("frappe_whatsapp without window.py (older companion pin)")


def refuse_transcript(intent):
	"""A producer whose business authority was revoked after queueing."""
	GUARD_CALLS.append(intent.transcript_message)
	return "revoked"


class TestOutboxBridge(TestOutbox):
	@contextmanager
	def person(
		self, user=None, cmd="crm.api.whatsapp.create_whatsapp_message", path=None, form=None, reply=True
	):
		"""A logged-in request; `reply` is what the composer endpoints declare."""
		user = user or self.users["one"]
		frappe.set_user(user)
		request = SimpleNamespace(path=path or "/api/method/" + cmd)
		with (
			patch.object(frappe.local, "request", request, create=True),
			patch.dict(frappe.local.form_dict, {"cmd": cmd, **(form or {})}),
			bridge.person_reply() if reply else nullcontext(),
		):
			yield

	def row(self, text="Fictional reply", **fields):
		doc = frappe.get_doc(
			{
				"doctype": "WhatsApp Message",
				"type": "Outgoing",
				"to": self.peer,
				"whatsapp_account": self.account.name,
				"message": text,
				"content_type": "text",
				"doco_sent_by_type": "Human",
				**fields,
			}
		)
		doc.insert(ignore_permissions=True)
		return doc

	def intent_for(self, row):
		return frappe.db.get_value(api.DOCTYPE, {"transcript_message": row.name}, "name")

	def status(self, row):
		return frappe.db.get_value(
			"WhatsApp Message", row.name, ["status", "message_id", "failure_reason"], as_dict=True
		)

	def test_outbox_bridge_reply_to_unowned_takes_control_then_delivers_on_its_row(self):
		self.command("release", 2)
		with self.person():
			row = self.row()
		self.assertEqual(self.status(row).status, "Queued")
		name = self.intent_for(row)
		doc = api._load(name)
		self.assertEqual(
			(doc.origin, doc.purpose, doc.actor_user, doc.state),
			("Human", "manual", self.users["one"], "Queued"),
		)
		owner = frappe.db.get_value(
			"CRM Conversation", self.doc.name, ["human_owner", "generation"], as_dict=True
		)
		self.assertEqual(
			(owner.human_owner, owner.generation), (self.users["one"], doc.conversation_generation)
		)
		self.assertTrue(
			frappe.db.exists(
				"CRM Conversation Control Event",
				{"conversation": self.doc.name, "action": "take", "reason": "first_reply"},
			)
		)
		frappe.set_user("Administrator")
		doc, send = self.dispatch(name, {"state": "Accepted", "provider_message_id": "wamid.bridged"})
		self.assertEqual(doc.state, "Accepted")
		self.assertEqual(send.call_args.args[0].name, name)
		self.assertEqual((self.status(row).status, self.status(row).message_id), ("Success", "wamid.bridged"))

	def test_outbox_bridge_refuses_what_ownership_forbids_without_writing(self):
		before = frappe.db.count("WhatsApp Message", {"to": self.peer})
		with self.person(self.users["two"]):
			with self.assertRaises(bridge.NativeSendRefused) as refused:
				self.row()
		self.assertEqual(refused.exception.reason_code, "conversation_owned")
		# A generic document client cannot forge automation provenance past ownership.
		forged = {"doc": json.dumps({"doctype": "WhatsApp Message", "doco_sent_by_type": "Automation"})}
		with self.person(self.users["two"], cmd="frappe.client.insert", form=forged, reply=False):
			with self.assertRaises(bridge.NativeSendRefused):
				self.row(doco_sent_by_type="Automation", doco_automation_source="forged")
		with self.person(self.users["two"], path="/api/resource/WhatsApp%20Message", cmd="", reply=False):
			with self.assertRaises(bridge.NativeSendRefused):
				self.row(doco_sent_by_type="Automation")
		for state, reason in (
			("Bot", "bot_in_control"),
			("Paused", "conversation_paused"),
			("Closed", "conversation_closed"),
		):
			frappe.db.set_value(
				"CRM Conversation", self.doc.name, {"control_state": state, "human_owner": None}
			)
			with self.subTest(state=state), self.person():
				with self.assertRaises(bridge.NativeSendRefused) as refused:
					self.row()
				self.assertEqual(refused.exception.reason_code, reason)
		frappe.set_user("Administrator")
		self.assertEqual(frappe.db.count("WhatsApp Message", {"to": self.peer}), before)
		self.assertFalse(
			frappe.db.exists(
				api.DOCTYPE, {"transcript_message": ["is", "set"], "conversation": self.doc.name}
			)
		)

	def test_outbox_bridge_closed_window_refuses_free_form_but_queues_a_template(self):
		frappe.db.set_value(
			"Meta Webhook Receipt",
			{"account_id": self.account_id, "event_type": "message"},
			"state",
			"Ignored",
		)
		with self.person():
			with self.assertRaises(bridge.NativeSendRefused) as refused:
				self.row()
		self.assertEqual(refused.exception.reason_code, "customer_window_unverified")
		frappe.set_user("Administrator")
		template = frappe.get_doc(
			{
				"doctype": "WhatsApp Templates",
				"template_name": "fictional_notice_" + uuid4().hex[:6],
				"actual_name": "fictional_notice",
				"language_code": "es_MX",
				"category": "UTILITY",
				"template": "Fictional notice",
				"whatsapp_account": self.account.name,
				"status": "APPROVED",
				"creation": frappe.utils.now_datetime(),
				"modified": frappe.utils.now_datetime(),
				"owner": "Administrator",
			}
		)
		template.db_insert()  # insert() would register the template with Meta
		with self.person():
			row = self.row(text="", message_type="Template", template=template.name)
		doc = api._load(self.intent_for(row))
		self.assertEqual((doc.origin, doc.purpose), ("Human", "service"))
		frappe.set_user("Administrator")
		doc, send = self.dispatch(doc.name)
		self.assertEqual(doc.state, "Accepted")

	def test_outbox_bridge_notice_ignores_owner_and_survives_a_control_change(self):
		frappe.set_user(self.users["two"])
		row = self.row(
			text="Fictional repair notice",
			doco_sent_by_type="Automation",
			doco_automation_source="tracker_notify:fictional",
			doco_actor_user=self.users["two"],
		)
		name = self.intent_for(row)
		self.assertEqual(
			(api._load(name).origin, api._load(name).actor_user), ("Automation", "Administrator")
		)
		frappe.set_user(self.users["one"])
		self.command("transfer", 2, owner=self.users["manager"])
		frappe.set_user("Administrator")
		doc, send = self.dispatch(name)
		self.assertEqual(doc.state, "Accepted")
		self.assertEqual(self.status(row).status, "Success")

	def test_outbox_bridge_failure_is_visible_on_the_row_and_retry_requeues_it(self):
		with self.person():
			row = self.row()
		name = self.intent_for(row)
		frappe.set_user("Administrator")
		doc, _ = self.dispatch(name, {"state": "Failed", "reason_code": "provider_rejected"})
		failed = self.status(row)
		self.assertEqual(failed.status, "failed")
		self.assertEqual(failed.failure_reason, bridge.reason_message("provider_rejected"))
		frappe.set_user(self.users["one"])
		self.assertEqual(api.retry_intent(name)["state"], "Queued")
		self.assertEqual(self.status(row).status, "Queued")
		frappe.set_user("Administrator")
		doc, _ = self.dispatch(name)
		self.assertEqual((doc.state, self.status(row).status), ("Accepted", "Success"))

	def test_outbox_bridge_uncertain_send_is_marked_unknown_and_never_retried(self):
		with self.person():
			row = self.row()
		name = self.intent_for(row)
		frappe.set_user("Administrator")
		self.dispatch(name, {"state": "Unknown", "reason_code": "provider_response_uncertain"})
		self.assertEqual(self.status(row).status, "unknown")
		frappe.set_user(self.users["one"])
		with self.assertRaises(frappe.ValidationError):
			api.retry_intent(name)

	def test_outbox_native_reply_without_a_row_is_projected_into_the_transcript(self):
		name = self.queue("Fictional Conversaciones reply")["name"]
		frappe.set_user("Administrator")
		doc, _ = self.dispatch(name, {"state": "Accepted", "provider_message_id": "wamid.projected"})
		provenance = frappe.db.has_column("WhatsApp Message", "doco_sent_by_type")
		row = frappe.db.get_value(
			"WhatsApp Message",
			bridge.PROJECTED_PREFIX + name,
			[
				"type",
				"to",
				"message",
				"status",
				"message_id",
				"whatsapp_account",
				*(["doco_sent_by_type"] if provenance else []),
			],
			as_dict=True,
		)
		self.assertEqual(
			(row.type, row.to, row.message, row.status, row.message_id, row.whatsapp_account),
			(
				"Outgoing",
				self.peer,
				"Fictional Conversaciones reply",
				"Success",
				"wamid.projected",
				self.account.name,
			),
		)
		if provenance:
			self.assertEqual(row.doco_sent_by_type, "Human")
		# A replayed transition updates the same row instead of adding another.
		bridge.project_transcript(api._load(name))
		self.assertEqual(frappe.db.count("WhatsApp Message", {"message_id": "wamid.projected"}), 1)

	def test_outbox_bridge_leaves_demo_accounts_and_other_recipients_on_the_legacy_path(self):
		account = frappe.get_doc("WhatsApp Account", self.account.name)
		self.assertEqual(bridge.governing_conversation(account, self.peer), self.doc.name)
		self.assertIsNone(bridge.governing_conversation(account, "5215550100000"))
		account.mode = "Demo"
		self.assertIsNone(bridge.governing_conversation(account, self.peer))

	def test_outbox_bridge_resending_an_existing_row_requeues_its_own_intent(self):
		with self.person():
			row = self.row()
		name = self.intent_for(row)
		frappe.set_user("Administrator")
		self.dispatch(name, {"state": "Failed", "reason_code": "provider_rejected"})
		existing = frappe.get_doc("WhatsApp Message", row.name)
		with self.person():
			existing.send_outgoing()
		self.assertTrue(existing.flags.get("native_deferred"))
		self.assertEqual(api._load(name).state, "Queued")
		self.assertEqual(frappe.db.count(api.DOCTYPE, {"transcript_message": row.name}), 1)
		frappe.set_user("Administrator")
		self.dispatch(name, {"state": "Unknown", "reason_code": "provider_response_uncertain"})
		with self.person(), self.assertRaises(bridge.NativeSendRefused) as refused:
			frappe.get_doc("WhatsApp Message", row.name).send_outgoing()
		self.assertIn(refused.exception.reason_code, {"transcript_not_retryable"})

	def test_outbox_bridge_declared_producers_decide_origin_not_provenance_or_desk_clicks(self):
		# An approval flow reusing a composer function stays an automated notice.
		with self.person(self.users["two"], reply=False), bridge.automated_send(), bridge.person_reply():
			approved = self.row(text="Fictional approved reply")
		self.assertEqual(api._load(self.intent_for(approved)).origin, "Automation")
		# A Desk save of another document that sends a notice is automated too,
		# even though the provenance field defaults to Human.
		repair = {"doc": json.dumps({"doctype": "Fictional Repair Order", "name": "RO-1"})}
		with self.person(self.users["two"], cmd="frappe.desk.form.save.savedocs", form=repair, reply=False):
			notice = self.row(text="Fictional repair ready")
		self.assertEqual(api._load(self.intent_for(notice)).origin, "Automation")

	def test_outbox_bridge_normalizes_recipient_and_survives_a_deleted_row(self):
		with self.person():
			row = self.row(to="+" + self.peer)
		self.assertEqual(frappe.db.get_value("WhatsApp Message", row.name, "to"), self.peer)
		name = self.intent_for(row)
		frappe.db.delete("WhatsApp Message", {"name": row.name})
		frappe.set_user("Administrator")
		doc, _ = self.dispatch(name, {"state": "Accepted", "provider_message_id": "wamid.orphaned-row"})
		self.assertEqual(doc.state, "Accepted")

	def test_outbox_bridge_busy_conversation_asks_to_retry_in_spanish(self):
		from crm.api import conversations as control

		def busy(name, timeout=5):
			control._conflict()

		with self.person(), patch.object(control, "conversation_fence", side_effect=busy):
			with self.assertRaises(bridge.NativeSendRefused) as refused:
				self.row()
		self.assertEqual(refused.exception.reason_code, "conversation_busy")

	def test_outbox_bridge_preview_and_dispatch_agree_on_the_mexican_alias(self):
		_needs_window(self)
		account = frappe.get_doc("WhatsApp Account", self.account.name)
		national = self.peer[3:]
		self.assertEqual(bridge.governing_peer(account, "52" + national), (self.doc.name, self.peer))
		self.assertEqual(bridge.governing_peer(account, self.peer), (self.doc.name, self.peer))
		# National input is the caller's to internationalize; never a ten-digit suffix match.
		self.assertEqual(bridge.governing_peer(account, national), (None, None))
		self.assertEqual(bridge.governing_peer(account, "1" + national), (None, None))

	def test_outbox_window_evidence_is_per_account_app_and_exact_peer(self):
		_needs_window(self)
		from frappe_whatsapp import window

		frappe.set_user("Administrator")
		now = int(__import__("time").time())
		account = frappe.db.get_value(
			"WhatsApp Account", self.account.name, ["name", "phone_id", "app_id", "status"], as_dict=True
		)
		opened = window.is_open(account, "52" + self.peer[3:])
		self.assertTrue(opened.open)
		self.assertEqual(opened.peer, self.peer)
		other_id = "97" + str(int(uuid4().hex[:12], 16))
		other = frappe.get_doc(
			{
				"doctype": "WhatsApp Account",
				"account_name": self.prefix + "-b-" + uuid4().hex[:6],
				"phone_id": other_id,
				"status": "Active",
				"mode": "Live",
				"app_id": "9800001",
				"is_default_incoming": 0,
				"is_default_outgoing": 0,
			}
		).insert()
		self.assertEqual(window.is_open(other.name, self.peer).reason, "closed")
		for label, kwargs in (
			("other app", {"app": "1234567"}),
			("future", {"timestamp": now + 120}),
			("exactly 24 h", {"timestamp": now - window.WINDOW_SECONDS}),
			("unprocessed", {"state": "Failed"}),
		):
			with self.subTest(label=label):
				self.inbound(account=other_id, **kwargs)
				self.assertFalse(window.is_open(other.name, self.peer, now=now).open)
		self.inbound(account=other_id, timestamp=now - window.WINDOW_SECONDS + 60)
		self.assertTrue(window.is_open(other.name, self.peer, now=now).open)

	def test_outbox_bridge_control_preview_never_takes_the_conversation(self):
		self.command("release", 2)
		preview = bridge.control_preview(self.doc.name, self.users["one"])
		self.assertEqual((preview["state"], preview["owner"], preview["action"]), ("Human", None, "take"))
		self.assertIsNone(frappe.db.get_value("CRM Conversation", self.doc.name, "human_owner"))
		self.command("take", 3)
		self.assertIsNone(bridge.control_preview(self.doc.name, self.users["one"])["action"])
		self.assertEqual(
			bridge.control_preview(self.doc.name, self.users["two"])["action"], "conversation_owned"
		)
		if self.shop:
			# Without the shop's User Permission the account is out of scope.
			self.assertEqual(
				bridge.control_preview(self.doc.name, self.users["outsider"])["action"],
				"authority_revoked",
			)

	def test_outbox_bridge_producer_guard_rechecks_at_dispatch_and_retry(self):
		with self.person():
			row = self.row()
		name = self.intent_for(row)
		frappe.set_user("Administrator")
		hooks = frappe.get_hooks

		def get_hooks(hook=None, *args, **kwargs):
			if hook == "crm_transcript_dispatch_guard":
				return ["crm.tests.test_outbox.refuse_transcript"]
			return hooks(hook, *args, **kwargs)

		GUARD_CALLS.clear()
		with patch.object(frappe, "get_hooks", side_effect=get_hooks):
			doc, send = self.dispatch(name)
		send.assert_not_called()
		self.assertEqual((doc.state, doc.reason_code), ("Blocked", "producer_authority_changed"))
		self.assertEqual(GUARD_CALLS, [row.name])
		self.assertIn("ya no está autorizado", bridge.reason_message("producer_authority_changed"))

	def test_outbox_bridge_two_alias_conversations_are_both_offered(self):
		_needs_window(self)
		account = frappe.get_doc("WhatsApp Account", self.account.name)
		other = "52" + self.peer[3:]
		from crm.api import conversations as control

		second = control.get_or_create("WhatsApp", self.account_id, other)
		self.assertEqual(
			bridge.governing_peers(account, other), [(second.name, other), (self.doc.name, self.peer)]
		)

	def test_outbox_bridge_first_contact_opens_a_conversation_owned_by_the_sender(self):
		account = frappe.get_doc("WhatsApp Account", self.account.name)
		self.assertEqual(
			bridge.open_first_contact(account, self.peer, self.users["one"], "S-0"), self.doc.name
		)
		stranger = "5215550100123"
		self.assertIsNone(bridge.governing_conversation(account, stranger))
		frappe.set_user(self.users["one"])
		name = bridge.open_first_contact(account, stranger, self.users["one"], "DS-first-1")
		frappe.set_user("Administrator")
		self.assertEqual(bridge.governing_conversation(account, stranger), name)
		row = frappe.db.get_value(
			"CRM Conversation", name, ["human_owner", "control_state", "peer_id"], as_dict=True
		)
		self.assertEqual(
			(row.human_owner, row.control_state, row.peer_id), (self.users["one"], "Human", stranger)
		)
		self.assertTrue(
			frappe.db.exists(
				"CRM Conversation Control Event",
				{"conversation": name, "action": "take", "reason": "first_reply"},
			)
		)
		self.assertIsNone(bridge.control_preview(name, self.users["one"])["action"])
		account.mode = "Demo"
		self.assertIsNone(bridge.open_first_contact(account, "5215550100124", self.users["one"], "DS-2"))
		self.assertIsNone(bridge.open_first_contact(account, None, self.users["one"], "DS-3"))


HOST = "tienda.example.invalid"


def jpeg():
	from PIL import Image

	picture = io.BytesIO()
	Image.new("RGB", (4, 4), (10, 120, 200)).save(picture, "JPEG")
	return picture.getvalue()


class TestOutboxCards(TestOutbox):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		cls.addClassCleanup(frappe.db.rollback)

	def setUp(self):
		if not self._testMethodName.startswith("test_outbox_card_"):
			self.skipTest("test_outbox's own case; it runs there")
		super().setUp()
		frappe.set_user("Administrator")
		self.enterContext(patch.object(media, "get_url", return_value="https://" + HOST))
		self.owner = SimpleNamespace(
			public_hosts=lambda: ["shop.example.invalid"],
			public_media=lambda url: url.startswith("https://shop.example.invalid/img/files/"),
		)
		self.enterContext(patch.object(media, "_owner", side_effect=lambda: self.owner))
		self.file = frappe.get_doc(
			{
				"doctype": "File",
				"file_name": f"ficha-{uuid4().hex[:8]}.jpg",
				"is_private": 0,
				"content": jpeg(),
			}
		).insert(ignore_permissions=True)
		self.photo = "https://" + HOST + self.file.file_url

	def card(self, **values):
		return {
			"type": "card",
			"title": "Funda Galaxy A15",
			"detail": "$150.00 — Disponible",
			"link": f"https://{HOST}/producto/FUN-A15",
			"image": self.photo,
			"button": "Ver producto",
			**values,
		}

	def bot_intent(self, frozen):
		"""A Bot intent as the customer run's adapter writes it (automation_customer.queue_message)."""
		name, now = uuid4().hex + uuid4().hex, now_datetime()
		doc = frappe.get_doc(
			{
				"doctype": api.DOCTYPE,
				"name": name,
				"action_key": name,
				"conversation": self.doc.name,
				"conversation_generation": frappe.db.get_value(control.DOCTYPE, self.doc.name, "generation"),
				"provider": self.doc.provider,
				"account_id": self.doc.account_id,
				"peer_id": self.doc.peer_id,
				"actor_user": self.users["one"],
				"origin": "Bot",
				"purpose": "automation",
				"run_name": "fixture-run",
				"source_doctype": "Chatflow Run",
				"source_name": "fixture-run",
				"source_action": "agent",
				"payload": frozen,
				"state": "Queued",
				"attempts": 0,
				"expires_at": frappe.utils.add_to_date(now, hours=1),
				"state_log": api._canonical([{"state": "Queued", "at": str(now), "reason": ""}]),
			}
		)
		doc.payload_hash = api._fingerprint(doc)
		api._mark(doc).insert(ignore_permissions=True)
		return name

	def granted(self):
		"""The run's grant and control as the customer adapter would answer for a live run."""
		self.enterContext(patch.object(api, "bot_dispatch_reason", return_value=None))
		self.enterContext(
			patch.object(
				control, "assert_current_generation", side_effect=lambda *a, **k: control._load(self.doc.name)
			)
		)

	def transport(self):
		from frappe.utils.password import set_encrypted_password
		from frappe_whatsapp import transport

		set_encrypted_password(
			"WhatsApp Account", self.account.name, "fictional-test-token", fieldname="token"
		)
		frappe.db.set_value("WhatsApp Account", self.account.name, "version", "v23.0")
		body = api._canonical(
			{
				"messaging_product": "whatsapp",
				"contacts": [{"input": self.peer, "wa_id": self.peer}],
				"messages": [{"id": "wamid.card-" + uuid4().hex[:8]}],
			}
		).encode()

		class Response:
			status_code = 200
			headers: ClassVar[dict[str, str]] = {
				"Content-Type": "application/json",
				"Content-Length": str(len(body)),
			}

			def iter_content(self, chunk_size):
				yield body

			def close(self):
				pass

		return patch.object(transport, "raw", return_value=Response())

	def test_outbox_card_whatsapp_photo_goes_out_as_the_exact_frozen_body(self):
		frozen = api.bot_payload(self.card(), self.doc)
		payload = json.loads(frozen)
		self.assertEqual((payload["type"], payload["image"]["link"]), ("image", self.photo))
		self.assertEqual(
			payload["image"]["caption"],
			f"*Funda Galaxy A15* — $150.00 — Disponible\nhttps://{HOST}/producto/FUN-A15",
		)
		name = self.bot_intent(frozen)
		self.granted()
		with self.transport() as http:
			self.worker(name)
		doc = api._load(name)
		self.assertEqual(doc.state, "Accepted")
		self.assertEqual(http.call_args.kwargs["data"], doc.payload.encode())
		self.assertEqual(api._projection(doc)["text"], payload["image"]["caption"])

	def test_outbox_card_without_photo_is_its_text_and_social_and_webchat_have_their_own(self):
		self.assertEqual(
			json.loads(api.bot_payload(self.card(image=None), self.doc))["text"]["body"],
			f"*Funda Galaxy A15* — $150.00 — Disponible\nhttps://{HOST}/producto/FUN-A15",
		)
		webchat = frappe._dict(provider="Webchat", account_id="a" * 64, peer_id="b" * 64)
		frozen = json.loads(api.bot_payload(self.card(), webchat))
		self.assertEqual(frozen["type"], "card")
		self.assertEqual(
			frozen["card"],
			{
				"title": "Funda Galaxy A15",
				"detail": "$150.00 — Disponible",
				"link": f"https://{HOST}/producto/FUN-A15",
				"image": self.photo,
				"button": "Ver producto",
			},
		)
		self.assertEqual(
			frozen["text"], f"Funda Galaxy A15 — $150.00 — Disponible\nhttps://{HOST}/producto/FUN-A15"
		)
		if api.channel_adapter("Messenger") is None or not hasattr(
			api.channel_adapter("Messenger"), "freeze_card"
		):
			return
		messenger = frappe._dict(provider="Messenger", account_id="1000000001", peer_id="2000000002")
		element = json.loads(api.bot_payload(self.card(), messenger))["message"]["attachment"]["payload"][
			"elements"
		][0]
		self.assertEqual(element["image_url"], self.photo)
		self.assertEqual(
			element["buttons"][0],
			{"type": "web_url", "url": f"https://{HOST}/producto/FUN-A15", "title": "Ver producto"},
		)

	def test_outbox_card_forged_urls_and_shapes_are_refused(self):
		private = frappe.get_doc(
			{
				"doctype": "File",
				"file_name": f"privada-{uuid4().hex[:8]}.jpg",
				"is_private": 1,
				"content": jpeg(),
			}
		).insert(ignore_permissions=True)
		for forged in (
			{"link": "https://evil.example.invalid/producto/x"},
			{"link": "http://" + HOST + "/producto/x"},
			{"link": "javascript:alert(1)"},
			{"link": f"https://user:pw@{HOST}/producto/x"},
			{"link": f"https://{HOST}:8443/producto/x"},
			{"image": "https://evil.example.invalid/files/x.jpg"},
			{"image": f"https://{HOST}{private.file_url}"},
			{"image": f"https://{HOST}/files/no-such-file.jpg"},
			{"image": f"https://{HOST}/files/../private/files/x.jpg"},
			{"image": self.photo + "?x=1"},
			{"image": "https://shop.example.invalid/files/x.jpg"},
			{"title": ""},
			{"title": "x" * 81},
			{"script": "<b>"},
			{"type": "image"},
		):
			with self.assertRaises(frappe.ValidationError, msg=str(forged)):
				api.bot_payload(self.card(**forged), self.doc)
		self.assertIsNone(
			media.url_reason("https://shop.example.invalid/img/files/a.jpg?w=800&fmt=jpeg", media=True)
		)
		self.assertIsNone(media.url_reason("https://shop.example.invalid/producto/A", media=False))

	def test_outbox_card_a_photo_made_private_stops_the_send(self):
		name = self.bot_intent(api.bot_payload(self.card(), self.doc))
		frappe.db.set_value("File", self.file.name, "is_private", 1)
		self.granted()
		with self.transport() as http:
			self.worker(name)
		doc = api._load(name)
		self.assertEqual((doc.state, doc.reason_code), ("Blocked", "card_image_not_public"))
		http.assert_not_called()

	def test_outbox_card_a_domain_removed_stops_the_send(self):
		name = self.bot_intent(
			api.bot_payload(self.card(link="https://shop.example.invalid/producto/A"), self.doc)
		)
		self.owner = SimpleNamespace(public_hosts=lambda: [], public_media=lambda url: False)
		self.granted()
		with self.transport() as http:
			self.worker(name)
		self.assertEqual(api._load(name).reason_code, "card_host_not_public")
		http.assert_not_called()

	def test_outbox_card_people_still_send_plain_text_only(self):
		frappe.set_user(self.users["one"])
		with self.assertRaises(frappe.ValidationError):
			api.queue_message(self.doc.name, 2, uuid4().hex, self.card())

	def test_outbox_card_webchat_transcript_keeps_the_card(self):
		from crm.api import webchat

		frozen = webchat.validate_payload(
			{
				"type": "card",
				"text": "Funda — $150.00",
				"card": {
					"title": "Funda",
					"detail": "$150.00",
					"link": f"https://{HOST}/producto/F",
					"button": "Ver producto",
				},
			},
			account_id="a" * 64,
			peer_id="b" * 64,
		)
		self.assertIn(b'"card"', frozen)
		for bad in (
			{"title": "", "button": "Ver"},
			{"title": "x", "button": "Ver", "link": "http://x.example"},
			{"title": "x", "button": "Ver", "onclick": "y"},
		):
			with self.assertRaises(ValueError):
				webchat.validate_payload(
					{"type": "card", "text": "x", "card": bad}, account_id="a" * 64, peer_id="b" * 64
				)
		row = frappe._dict(
			name="c" * 64,
			text="Funda — $150.00",
			direction="Outgoing",
			creation=now_datetime(),
			card=json.dumps(
				{
					"title": "Funda",
					"detail": "$150.00",
					"button": "Ver producto",
					"link": f"https://{HOST}/producto/F",
				}
			),
		)
		self.assertEqual(webchat._message_projection(row)["card"]["link"], f"https://{HOST}/producto/F")
		row.card = '{"title": "<script>", "button": 7}'
		self.assertNotIn("card", webchat._message_projection(row))


DEFER = {}


def defer_transcript(intent):
	"""A producer whose sending hours are over answers with the next opening."""
	return DEFER.get("until")


def defer_breaks(intent):
	raise RuntimeError("fictional producer outage")


class TestOutboxDefer(TestOutboxBridge):
	@contextmanager
	def producer(self, until=None, hook="crm.tests.test_outbox.defer_transcript"):
		DEFER["until"] = until
		hooks = frappe.get_hooks

		def get_hooks(name=None, *args, **kwargs):
			if name == "crm_transcript_dispatch_defer":
				return [hook]
			return hooks(name, *args, **kwargs)

		with patch.object(frappe, "get_hooks", side_effect=get_hooks):
			yield

	def transcript_intent(self):
		with self.person():
			row = self.row()
		frappe.set_user("Administrator")
		return self.intent_for(row)

	def test_outbox_defer_parks_the_intent_without_spending_an_attempt(self):
		name = self.transcript_intent()
		until = now_datetime().replace(microsecond=0) + timedelta(hours=2)
		with self.producer(until):
			doc, send = self.dispatch(name)
		send.assert_not_called()
		self.assertEqual(
			(doc.state, doc.reason_code, doc.attempts), ("Deferred", "producer_window_closed", 0)
		)
		self.assertEqual(get_datetime(doc.next_attempt_at), until)
		frappe.db.set_value(api.DOCTYPE, name, "next_attempt_at", now_datetime() - timedelta(minutes=1))
		with self.producer(None):
			doc, send = self.dispatch(name)
		send.assert_called_once()
		self.assertEqual((doc.state, doc.attempts), ("Accepted", 1))

	def test_outbox_defer_past_expiry_blocks_as_expired(self):
		name = self.transcript_intent()
		expires = get_datetime(api._load(name).expires_at)
		with self.producer(expires + timedelta(hours=1)):
			doc, send = self.dispatch(name)
		send.assert_not_called()
		self.assertEqual((doc.state, doc.reason_code, doc.attempts), ("Blocked", "reply_expired", 0))

	def test_outbox_defer_hook_failure_does_not_park(self):
		name = self.transcript_intent()
		with self.producer(hook="crm.tests.test_outbox.defer_breaks"):
			doc, send = self.dispatch(name)
		send.assert_called_once()
		self.assertEqual((doc.state, doc.attempts), ("Accepted", 1))
		self.assertTrue(frappe.db.exists("Error Log", {"method": "CRM transcript dispatch defer failed"}))

	def test_outbox_recover_dispatches_a_due_deferred_intent(self):
		name = self.transcript_intent()
		frappe.db.set_value(
			api.DOCTYPE,
			name,
			{"state": "Deferred", "next_attempt_at": now_datetime() + timedelta(hours=1)},
		)
		with patch.object(api, "_enqueue") as enqueue:
			api.recover_intents()
		self.assertNotIn(name, enqueue.call_args.args[0])
		frappe.db.set_value(api.DOCTYPE, name, "next_attempt_at", now_datetime() - timedelta(minutes=1))
		with patch.object(api, "_enqueue") as enqueue:
			api.recover_intents()
		self.assertIn(name, enqueue.call_args.args[0])


class TestOutboxDeliverySql(unittest.TestCase):
	def setUp(self):
		self.point = "outbox_delivery_" + uuid4().hex
		frappe.db.savepoint(self.point)
		self.addCleanup(frappe.db.rollback, save_point=self.point)
		self.addCleanup(frappe.set_user, frappe.session.user)
		frappe.set_user("Administrator")
		self.account = self.new_account()
		self.peer = "52" + str(int(uuid4().hex[:12], 16))
		self.now = int(time.time()) - 5
		self.mid = "wamid.delivery-" + uuid4().hex
		self.enterContext(patch.object(frappe, "request", None))
		for target in (
			"frappe_whatsapp.transport.raw",
			"frappe_whatsapp.transport.api",
			"frappe.enqueue",
			"frappe.sendmail",
		):
			self.enterContext(
				patch(target, side_effect=AssertionError("delivery invoked outbound side effect"))
			)
		self.realtime = self.enterContext(patch.object(frappe, "publish_realtime"))
		self.conversation = control.get_or_create("WhatsApp", self.account.phone_id, self.peer)
		control.apply_control(self.conversation.name, "take", 1, uuid4().hex)
		self.intent = self.new_intent(self.mid)

	def new_account(self):
		return frappe.get_doc(
			{
				"doctype": "WhatsApp Account",
				"account_name": "delivery-" + uuid4().hex,
				"phone_id": "97" + str(int(uuid4().hex[:12], 16)),
				"app_id": "998801",
				"business_id": "998802",
				"status": "Active",
				"mode": "Live",
				"version": "v23.0",
				"url": "https://graph.facebook.com",
				"token": "fictional-never-used",
				"app_secret": "fictional-delivery-secret",
			}
		).insert(ignore_permissions=True)

	def new_intent(self, mid=None, *, state="Accepted"):
		name = outbox.queue_message(
			self.conversation.name, 2, uuid4().hex, {"type": "text", "text": "Frozen native reply"}
		)["name"]
		with control.conversation_fence(self.conversation.name):
			doc = outbox._load(name)
			outbox._transition(doc, "Claimed", attempts=1, claim_token=uuid4().hex)
			outbox._transition(doc, "Submitting", submitted_at=delivery._timestamp(self.now - 10))
			if state == "Accepted":
				outbox._transition(
					doc, "Accepted", provider_message_id=mid, accepted_at=delivery._timestamp(self.now - 9)
				)
			else:
				outbox._transition(doc, state, "fixture_uncertain")
		return doc

	def receipt(self, status="delivered", *, timestamp=None, mid=None, peer=None, account=None):
		account = account or self.account
		entry = {
			"id": mid or self.mid,
			"status": status,
			"recipient_id": peer or self.peer,
			"timestamp": str(self.now if timestamp is None else timestamp),
		}
		if status == "failed":
			entry["errors"] = [{"code": 131000, "message": "private provider text and fake secret"}]
		body = json.dumps(
			{
				"object": "whatsapp_business_account",
				"entry": [
					{
						"id": account.business_id,
						"changes": [
							{
								"field": "messages",
								"value": {
									"messaging_product": "whatsapp",
									"metadata": {"phone_number_id": account.phone_id},
									"statuses": [entry],
								},
							}
						],
					}
				],
			}
		).encode()
		request = SimpleNamespace(
			method="POST",
			get_data=lambda: body,
			headers={"X-Hub-Signature-256": signature.expected_signature("fictional-delivery-secret", body)},
		)
		with (
			patch.object(frappe, "request", request),
			patch.object(signature, "_accounts", return_value=[account]),
		):
			name = webhook.post()[0]  # Actual HMAC verifier, atomizer and SQL receipt writer.
		frappe.db.set_value(
			"Meta Webhook Receipt",
			name,
			{"state": "Processing", "attempts": 1, "lease_until": now_datetime() + timedelta(minutes=5)},
			update_modified=False,
		)
		return frappe.get_doc("Meta Webhook Receipt", name), entry

	@contextmanager
	def context(self, receipt):
		before = frappe.flags.get("meta_webhook_receipt")
		frappe.flags.meta_webhook_receipt = receipt.name
		try:
			yield
		finally:
			frappe.flags.meta_webhook_receipt = before

	def apply(self, receipt, **kwargs):
		with self.context(receipt):
			return delivery.apply_delivery_receipt(receipt.name, **kwargs)

	def test_signed_guest_receipt_updates_native_intent_without_legacy_message(self):
		receipt, entry = self.receipt()
		# Native sends keep only their own transcript projection, never a legacy row.
		self.assertFalse(
			frappe.db.exists(
				"WhatsApp Message", {"message_id": self.mid, "name": ["not like", "wa-native-%"]}
			)
		)
		frappe.set_user("Guest")
		result = self.apply(receipt, expected_entry=entry, account_records=(self.account.name,))
		self.assertTrue(result["matched"])
		self.assertEqual((result["intent_name"], result["intent_state"]), (self.intent.name, "Delivered"))
		self.intent.reload()
		self.assertEqual(self.intent.delivered_at, delivery._timestamp(self.now))
		self.assertFalse(self.intent.read_at)
		self.assertEqual(self.intent.provider_message_id, self.mid)

	def test_real_wa_bridge_validates_and_folds_without_existing_legacy_row(self):
		from frappe_whatsapp.delivery import fold_native_delivery

		receipt, entry = self.receipt()
		with self.context(receipt):
			result = fold_native_delivery(entry, (self.account.name,))
		self.assertTrue(result["matched"])
		self.assertEqual(result["intent_state"], "Delivered")
		# Native sends keep only their own transcript projection, never a legacy row.
		self.assertFalse(
			frappe.db.exists(
				"WhatsApp Message", {"message_id": self.mid, "name": ["not like", "wa-native-%"]}
			)
		)

	def test_delivered_then_read_uses_provider_times_and_does_not_downgrade(self):
		delivered, _ = self.receipt()
		read, _ = self.receipt("read", timestamp=self.now + 1)
		self.apply(delivered)
		self.apply(read)
		self.intent.reload()
		self.assertEqual(
			(self.intent.state, self.intent.delivered_at, self.intent.read_at),
			("Read", delivery._timestamp(self.now), delivery._timestamp(self.now + 1)),
		)
		before = self.intent.state_log
		for status in ("sent", "delivered", "failed"):
			receipt, _ = self.receipt(status, timestamp=self.now + 2)
			self.assertEqual(self.apply(receipt)["intent_state"], "Read")
		self.intent.reload()
		self.assertEqual(self.intent.state_log, before)

	def test_read_before_delivered_preserves_stronger_evidence_without_inventing_time(self):
		receipt, _ = self.receipt("read")
		self.apply(receipt)
		receipt, _ = self.receipt("delivered", timestamp=self.now - 1)
		self.apply(receipt)
		self.intent.reload()
		self.assertEqual(self.intent.state, "Read")
		self.assertIsNone(self.intent.delivered_at)
		self.assertEqual(self.intent.read_at, delivery._timestamp(self.now))

	def test_same_status_duplicate_is_idempotent_without_new_state_log_entry(self):
		receipt, _ = self.receipt()
		self.apply(receipt)
		self.intent.reload()
		before = self.intent.state_log
		self.assertEqual(self.apply(receipt)["reason_code"], "native_delivery_already_recorded")
		another, _ = self.receipt(timestamp=self.now + 1)
		self.apply(another)
		self.intent.reload()
		self.assertEqual(self.intent.state_log, before)
		self.assertEqual(self.intent.delivered_at, delivery._timestamp(self.now))

	def test_failed_async_is_static_not_retryable_and_can_upgrade_positive_evidence(self):
		failed, _ = self.receipt("failed")
		self.apply(failed)
		self.intent.reload()
		self.assertEqual((self.intent.state, self.intent.reason_code), ("Failed", "provider_delivery_failed"))
		self.assertFalse(outbox._projection(self.intent)["can_retry"])
		self.assertNotIn("private provider", self.intent.state_log)
		receipt, _ = self.receipt("sent")
		self.assertEqual(self.apply(receipt)["intent_state"], "Failed")
		delivered, _ = self.receipt("delivered", timestamp=self.now + 1)
		self.assertEqual(self.apply(delivered)["intent_state"], "Delivered")
		self.intent.reload()
		self.assertFalse(self.intent.reason_code)

	def test_failed_with_id_can_upgrade_directly_to_read(self):
		failed, _ = self.receipt("failed")
		self.apply(failed)
		read, _ = self.receipt("read")
		self.assertEqual(self.apply(read)["intent_state"], "Read")

	def test_pending_unknown_without_id_never_correlates_by_body_or_time(self):
		unknown = self.new_intent(state="Unknown")
		receipt, _ = self.receipt(mid="wamid.unrecorded")
		result = self.apply(receipt)
		self.assertEqual(result, {"matched": False, "reason_code": "native_delivery_target_missing"})
		unknown.reload()
		self.assertEqual(unknown.state, "Unknown")
		self.assertFalse(unknown.provider_message_id)
		self.assertFalse(frappe.db.exists("WhatsApp Message", {"message_id": "wamid.unrecorded"}))

	def test_foreign_account_or_peer_with_same_message_id_does_not_match(self):
		foreign = self.new_account()
		for options in ({"account": foreign}, {"peer": self.peer + "1"}):
			receipt, _ = self.receipt(**options)
			self.assertFalse(self.apply(receipt)["matched"])
		self.intent.reload()
		self.assertEqual(self.intent.state, "Accepted")
		self.assertFalse(
			frappe.db.exists(
				control.DOCTYPE, control.conversation_key("WhatsApp", self.account.phone_id, self.peer + "1")
			)
		)

	def test_legacy_unkeyed_duplicate_targets_are_ambiguous_and_unchanged(self):
		# Pre-column historical rows have no provider key; the additive migration
		# does not backfill them. New keyed rows must still retain the DB constraint.
		frappe.db.set_value(
			outbox.DOCTYPE, self.intent.name, "provider_message_key", None, update_modified=False
		)
		other = self.new_intent(self.mid)
		receipt, _ = self.receipt()
		with self.assertRaisesRegex(delivery.DeliveryError, "native_delivery_target_ambiguous"):
			self.apply(receipt)
		self.intent.reload()
		other.reload()
		self.assertEqual((self.intent.state, other.state), ("Accepted", "Accepted"))

	def test_http_flag_only_nonprocessing_and_tampered_receipts_are_rejected(self):
		receipt, _ = self.receipt()
		with self.assertRaises(delivery.DeliveryError):
			delivery.apply_delivery_receipt(receipt.name)
		with (
			self.context(receipt),
			patch.object(frappe, "request", object()),
			self.assertRaises(delivery.DeliveryError),
		):
			delivery.apply_delivery_receipt(receipt.name)
		for field, value in (("state", "Processed"), ("payload_hash", "0" * 64), ("event_key", "0" * 64)):
			receipt, _ = self.receipt(timestamp=self.now - len(field))
			frappe.db.set_value("Meta Webhook Receipt", receipt.name, field, value, update_modified=False)
			with self.assertRaises(delivery.DeliveryError):
				self.apply(receipt)

	def test_mismatched_entry_or_scoped_account_cannot_grant_legacy_absence_success(self):
		receipt, entry = self.receipt()
		with self.assertRaises(delivery.DeliveryError):
			self.apply(receipt, expected_entry={**entry, "id": "wamid.other"})
		with self.assertRaises(delivery.DeliveryError):
			self.apply(receipt, account_records=("other-account",))

	def test_processing_without_attempt_or_live_lease_is_not_worker_authority(self):
		for values in (
			{"attempts": 0},
			{"lease_until": None},
			{"lease_until": now_datetime() - timedelta(seconds=1)},
		):
			receipt, _ = self.receipt()
			frappe.db.set_value("Meta Webhook Receipt", receipt.name, values, update_modified=False)
			with self.assertRaisesRegex(delivery.DeliveryError, "native_delivery_claim_required"):
				self.apply(receipt)
		self.intent.reload()
		self.assertEqual(self.intent.state, "Accepted")

	def test_future_millisecond_and_uninitialized_timestamps_are_rejected(self):
		for timestamp in (int(time.time()) + 600, int(time.time()) * 1000, 0, 1):
			receipt, _ = self.receipt(timestamp=timestamp)
			with self.assertRaisesRegex(delivery.DeliveryError, "native_delivery_timestamp_invalid"):
				self.apply(receipt)

	def test_lost_human_authority_does_not_erase_provider_delivery(self):
		control.apply_control(self.conversation.name, "release", 2, uuid4().hex)
		receipt, _ = self.receipt()
		with (
			patch.object(
				outbox, "_eligibility", side_effect=AssertionError("Delivery must not reauthorize a send")
			),
			patch.object(
				control,
				"_authorize",
				side_effect=AssertionError("Delivery must not require current actor rights"),
			),
		):
			self.assertEqual(self.apply(receipt)["intent_state"], "Delivered")

	def test_current_and_frozen_account_revision_mismatch_hold_evidence(self):
		receipt, _ = self.receipt()
		frappe.db.set_value("WhatsApp Account", self.account.name, "app_id", "998899", update_modified=False)
		with self.assertRaisesRegex(delivery.DeliveryError, "native_delivery_account_unavailable"):
			self.apply(receipt)
		self.account.reload()
		current_receipt, _ = self.receipt(account=self.account)
		with self.assertRaisesRegex(delivery.DeliveryError, "native_delivery_account_changed"):
			self.apply(current_receipt)

	def test_fence_is_owned_before_intent_lock_and_transition(self):
		receipt, _ = self.receipt()
		original = outbox._load

		def guarded(name):
			control._assert_fence(self.conversation.name)
			return original(name)

		with patch.object(outbox, "_load", side_effect=guarded):
			self.assertTrue(self.apply(receipt)["matched"])

	def test_outer_rollback_preserves_previous_work_and_reverts_delivery(self):
		receipt, _ = self.receipt()
		frappe.db.set_value("WhatsApp Account", self.account.name, "version", "v24.0", update_modified=False)
		point = "delivery_outer_" + uuid4().hex
		frappe.db.savepoint(point)
		self.apply(receipt)
		self.assertEqual(frappe.db.get_value(outbox.DOCTYPE, self.intent.name, "state"), "Delivered")
		frappe.db.rollback(save_point=point)
		self.intent.reload()
		self.assertEqual(self.intent.state, "Accepted")
		self.assertIsNone(self.intent.delivered_at)
		self.assertEqual(frappe.db.get_value("WhatsApp Account", self.account.name, "version"), "v24.0")


class LegacyGuardFixture(unittest.TestCase):
	def setUp(self):
		self.point = "legacy_guard_" + uuid4().hex
		frappe.db.savepoint(self.point)
		self.addCleanup(frappe.db.rollback, save_point=self.point)
		self.addCleanup(frappe.set_user, frappe.session.user)
		frappe.set_user("Administrator")
		self.enterContext(patch.object(frappe.local, "conf", frappe._dict(frappe.conf)))
		frappe.conf.maintenance_mode = 0
		self.enterContext(patch.object(frappe, "request", None))
		self.enterContext(patch.object(frappe, "enqueue", side_effect=AssertionError("No enqueue")))
		self.enterContext(patch.object(frappe, "publish_realtime"))
		self.account_id = "94" + str(int(uuid4().hex[:12], 16))
		self.peer = "52" + str(int(uuid4().hex[:12], 16))
		self.account = frappe.get_doc(
			{
				"doctype": "WhatsApp Account",
				"account_name": "legacy-" + uuid4().hex,
				"phone_id": self.account_id,
				"status": "Active",
				"mode": "Live",
				"app_id": "994001",
				"business_id": "994002",
				"version": "v23.0",
				"url": "https://graph.facebook.com",
				"token": "fictional-never-live",
			}
		).insert(ignore_permissions=True)
		self.payload = {
			"messaging_product": "whatsapp",
			"to": self.peer,
			"type": "text",
			"text": {"body": "Fictional guarded reply"},
		}
		self.name = control.conversation_key("WhatsApp", self.account_id, self.peer)

	def guard(self, **kwargs):
		return legacy.guard_legacy_send(
			"WhatsApp",
			kwargs.get("account", self.account_id),
			kwargs.get("peer", self.peer),
			payload=kwargs.get("payload", self.payload),
		)

	def open(self):
		return control.get_or_create("WhatsApp", self.account_id, self.peer)

	def native_intent(self):
		from frappe_whatsapp.webhook_receipts import record_events

		self.open()
		control.apply_control(self.name, "take", 1, uuid4().hex)
		receipt = record_events(
			[
				{
					"provider": "WhatsApp",
					"account_id": self.account_id,
					"app_id": self.account.app_id,
					"event_type": "message",
					"event_id": uuid4().hex,
					"payload": {
						"change": {
							"value": {
								"messages": [{"from": self.peer, "timestamp": str(int(time.time()) - 10)}]
							}
						}
					},
				}
			]
		)[0]
		frappe.db.set_value("Meta Webhook Receipt", receipt, "state", "Processed")
		return outbox.queue_message(
			self.name, 2, uuid4().hex, {"type": "text", "text": self.payload["text"]["body"]}
		)["name"]

	def private_identity(self, peer=None):
		if not frappe.db.exists("DocType", "Asistente Canal"):
			self.skipTest("The eight-app fixture includes private principal schema")
		frappe.get_doc(
			{
				"doctype": "Asistente Canal",
				"name": "legacy-private-" + uuid4().hex,
				"channel": "WhatsApp",
				"external_id": peer or self.peer,
				"role": "Staff",
				"enabled": 1,
				"owner": "Administrator",
				"modified_by": "Administrator",
				"creation": now_datetime(),
				"modified": now_datetime(),
				"docstatus": 0,
				"idx": 0,
			}
		).db_insert()


class TestLegacyGuardSql(LegacyGuardFixture):
	def test_absent_public_peer_keeps_fence_without_creating_or_committing(self):
		todo = frappe.get_doc({"doctype": "ToDo", "description": "Prior legacy request work"}).insert()
		with patch.object(frappe.db, "commit") as commit, patch.object(frappe.db, "rollback") as rollback:
			with self.guard():
				control._assert_fence(self.name)
				self.assertFalse(frappe.db.get_value(control.DOCTYPE, self.name, "name", for_update=True))
				self.assertTrue(frappe.db.exists("ToDo", todo.name))
			commit.assert_not_called()
			rollback.assert_not_called()
		self.assertFalse(frappe.db.exists(control.DOCTYPE, self.name))

	def test_any_control_state_denies_legacy_even_to_current_owner(self):
		self.open()
		for state in ("Human", "Bot", "Paused", "Closed"):
			frappe.db.set_value(
				control.DOCTYPE, self.name, {"control_state": state, "human_owner": "Administrator"}
			)
			with (
				self.subTest(state=state),
				self.assertRaisesRegex(legacy.LegacySendBlocked, "^native_outbound_intent_required$"),
			):
				with self.guard():
					self.fail("legacy HTTP authorized")

	def test_private_registration_without_customer_row_preserves_staff_route(self):
		self.private_identity()
		with self.guard():
			control._assert_fence(self.name)
		self.assertFalse(frappe.db.exists(control.DOCTYPE, self.name))

	def test_private_registration_is_not_an_exemption_for_existing_control(self):
		self.open()
		self.private_identity()
		with self.assertRaises(legacy.LegacySendBlocked):
			with self.guard():
				self.fail("private evidence overrode an existing control")

	def test_exact_other_account_and_peer_do_not_borrow_control(self):
		self.open()
		for kwargs in ({"account": self.account_id + "1"}, {"peer": self.peer + "1"}):
			with self.guard(**kwargs):
				pass

	def test_flags_roles_and_forged_context_do_not_grant_authority(self):
		self.open()
		with patch.object(
			frappe, "flags", frappe._dict(native_outbox=True, ignore_permissions=True, assistant_private=True)
		):
			with self.assertRaises(legacy.LegacySendBlocked):
				with self.guard():
					self.fail("caller flags authorized HTTP")
		for grant in (
			(
				"fake",
				"WhatsApp",
				self.account_id,
				self.peer,
				outbox._canonical(self.payload).encode(),
				"fake",
			),
			("fake", "WhatsApp", self.account_id, self.peer),
		):
			token = outbox._dispatch.set(grant)
			try:
				with self.assertRaises(legacy.LegacySendBlocked):
					with self.guard():
						self.fail("forged grant authorized HTTP")
			finally:
				outbox._dispatch.reset(token)

	def test_real_dispatch_capability_checks_exact_body_and_is_revoked_afterward(self):
		name = self.native_intent()
		from frappe_whatsapp import native_outbox

		def provider(intent, payload):
			with self.guard(payload=payload):
				control._assert_fence(self.name)
			with self.assertRaises(legacy.LegacySendBlocked):
				with self.guard(payload={**payload, "text": {"body": "Changed"}}):
					self.fail("substituted payload passed")
			return {"state": "Accepted", "provider_message_id": "wamid.legacy-real-grant"}

		with (
			patch.object(frappe.db, "rollback"),
			patch.object(frappe.db, "commit"),
			patch.object(native_outbox, "send_frozen", side_effect=provider),
		):
			outbox.dispatch_intent(name)
		self.assertEqual(outbox._load(name).state, "Accepted")
		with self.assertRaises(legacy.LegacySendBlocked):
			with self.guard():
				self.fail("expired grant survived dispatch")

	def test_missing_schema_and_current_read_error_are_static_holds(self):
		real_exists = frappe.db.exists
		with patch.object(
			frappe.db,
			"exists",
			side_effect=lambda dt, key, **kw: False if key == control.DOCTYPE else real_exists(dt, key, **kw),
		):
			with self.assertRaisesRegex(legacy.LegacySendBlocked, "^legacy_control_unavailable$"):
				with self.guard():
					pass
		with patch.object(frappe.db, "get_value", side_effect=RuntimeError("private DB secret")):
			with self.assertRaisesRegex(legacy.LegacySendBlocked, "^legacy_control_unavailable$"):
				with self.guard():
					pass

	def test_http_failure_does_not_mask_exception_or_rollback_prior_writes(self):
		todo = frappe.get_doc(
			{"doctype": "ToDo", "description": "Preserved after HTTP double fails"}
		).insert()
		with self.assertRaisesRegex(TimeoutError, "fictional timeout"), self.guard():
			raise TimeoutError("fictional timeout")
		self.assertTrue(frappe.db.exists("ToDo", todo.name))
		owned = frappe.db.sql("SELECT IS_USED_LOCK(%s)", control._lock_key(self.name))[0][0]
		self.assertIsNone(owned)

	def test_current_read_conflict_is_static_and_does_not_rollback_caller(self):
		with (
			patch.object(
				frappe.db, "get_value", side_effect=frappe.QueryDeadlockError("private SQL details")
			),
			patch.object(frappe.db, "rollback") as rollback,
			patch.object(frappe.db, "commit") as commit,
		):
			with self.assertRaisesRegex(legacy.LegacySendBlocked, "^legacy_control_conflict$"):
				with self.guard():
					pass
			rollback.assert_not_called()
			commit.assert_not_called()

	def test_tampered_row_scope_holds_without_remapping_identity(self):
		self.open()
		frappe.db.set_value(control.DOCTYPE, self.name, "peer_id", self.peer + "1")
		with self.assertRaisesRegex(legacy.LegacySendBlocked, "legacy_conversation_scope_invalid"):
			with self.guard():
				pass


class TestOutboxRealtimeScope(unittest.TestCase):
	def test_linked_transcript_defers_a_recipient_scoped_publish(self):
		row = frappe._dict(
			name="fictional-message", reference_doctype="CRM Lead", reference_name="fictional-lead", to="5200"
		)
		callbacks = []
		with (
			patch.object(frappe.db, "after_commit", SimpleNamespace(add=callbacks.append)),
			patch.object(frappe, "publish_realtime") as broadcast,
			patch("crm.permissions.whatsapp_read.publish_message") as scoped,
		):
			_publish(row)
			broadcast.assert_not_called()
			self.assertEqual(len(callbacks), 1)
			callbacks[0]()
		scoped.assert_called_once_with("fictional-message")

	def test_unlinked_or_clinical_transcript_never_broadcasts_site_wide(self):
		deferred = []
		with (
			patch.object(frappe.db, "after_commit", SimpleNamespace(add=deferred.append)),
			patch.object(frappe, "publish_realtime") as publish,
		):
			for doctype, name in ((None, None), ("CRM Lead", None), ("Patient", "fictional-patient")):
				_publish(frappe._dict(reference_doctype=doctype, reference_name=name, to="520000000000"))
		publish.assert_not_called()
		self.assertEqual(deferred, [])


RESERVATION = "Bot Budget Reservation"

BUCKET = "Bot Budget Bucket"


class TestOutboxReservations(TestOutbox):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		# Frappe's class setup returns early for a subclass of a class that already ran it, so it
		# never registers its rollback. Without this, the users TestConversations creates stay
		# pending, the next class commits them, and they count against the hourly user throttle.
		cls.addClassCleanup(frappe.db.rollback)

	def setUp(self):
		if self._testMethodName.startswith("test_outbox_reservation_") and (
			"doco" not in frappe.get_installed_apps()
		):
			self.skipTest("The bot budget ledger belongs to Doco")
		super().setUp()

	def intent(
		self, state="Blocked", *, origin="Bot", attempts=1, expired=True, submitted=False, reason=None
	):
		"""An intent frozen as bot_customer.queue_step freezes it, left where the dispatcher left it."""
		name, now = uuid4().hex + uuid4().hex, now_datetime()
		reason = reason or ("conversation_changed" if state == "Cancelled" else "native_run_changed")
		doc = frappe.get_doc(
			{
				"doctype": api.DOCTYPE,
				"name": name,
				"action_key": name,
				"conversation": self.doc.name,
				"conversation_generation": frappe.db.get_value(control.DOCTYPE, self.doc.name, "generation"),
				"provider": self.doc.provider,
				"account_id": self.doc.account_id,
				"peer_id": self.doc.peer_id,
				"actor_user": self.users["one"],
				"origin": origin,
				"purpose": "manual" if origin == "Human" else "automation",
				"run_name": "fixture-run" if origin == "Bot" else None,
				"source_doctype": "Chatflow Run",
				"source_name": "fixture-run",
				"source_action": "reply",
				"payload": api._payload({"type": "text", "text": "Fictional bot reply"}, self.doc),
				"state": state,
				"reason_code": reason,
				"attempts": attempts,
				"expires_at": now + timedelta(days=-1 if expired else 1),
				"submitted_at": now if submitted else None,
				"state_log": api._canonical(
					[
						{"state": "Queued", "at": str(now), "reason": ""},
						{"state": state, "at": str(now), "reason": reason},
					]
				),
			}
		)
		doc.payload_hash = api._fingerprint(doc)
		api._mark(doc).insert(ignore_permissions=True)
		return name

	def reserve(self, intent, *, state="Reserved", units=2):
		"""A ledger row as bot_budget.reserve and bind_outbound leave it, with its one bucket."""
		period, bucket, name = now_datetime().strftime("%Y-%m"), uuid4().hex * 2, uuid4().hex * 2
		frappe.get_doc(
			{
				"doctype": BUCKET,
				"name": bucket,
				"period": period,
				"scope": "site",
				"reserved": units if state == "Reserved" else 0,
				"consumed": units if state == "Consumed" else 0,
			}
		).db_insert()
		frappe.get_doc(
			{
				"doctype": RESERVATION,
				"name": name,
				"principal": "customer:fixture",
				"scope_key": "fixture",
				"request_hash": uuid4().hex,
				"period": period,
				"units": units,
				"state": state,
				"buckets": json.dumps([bucket]),
				"effect_key": api.DOCTYPE + ":" + intent,
			}
		).db_insert()
		return name, bucket

	def held(self, reservation, bucket):
		"""(reservation state, bucket reserved, bucket consumed)."""
		counts = frappe.db.get_value(BUCKET, bucket, ["reserved", "consumed"], as_dict=True)
		return frappe.db.get_value(RESERVATION, reservation, "state"), counts.reserved, counts.consumed

	def sweep(self, failures=0):
		# A failed row's real rollback would also discard this suite's uncommitted fixtures.
		with patch.object(frappe.db, "rollback"), patch.object(frappe, "log_error") as log:
			released = api.release_dead_reservations()
		self.assertEqual(log.call_count, failures)
		return released

	def test_outbox_reservation_expired_block_is_released_once(self):
		name = self.intent()
		hold = self.reserve(name)
		fields = ["state", "attempts", "reason_code", "state_log", "modified"]
		before = frappe.db.get_value(api.DOCTYPE, name, fields, as_dict=True)
		self.assertEqual(self.sweep(), 1)
		self.assertEqual(self.held(*hold), ("Released", 0, 0))
		# Only budget is freed: the intent row itself is never written.
		self.assertEqual(frappe.db.get_value(api.DOCTYPE, name, fields, as_dict=True), before)
		self.assertEqual(self.sweep(), 0)

	def test_outbox_reservation_retryable_block_keeps_its_hold(self):
		name = self.intent(expired=False, attempts=api.MAX_ATTEMPTS - 1)
		hold = self.reserve(name)
		# A retry can still queue it, and the claim then consumes this same hold.
		self.assertTrue(api._projection(api._load(name))["can_retry"])
		self.assertEqual(self.sweep(), 0)
		self.assertEqual(self.held(*hold), ("Reserved", 2, 0))

	def test_outbox_reservation_exhausted_attempts_release_before_expiry(self):
		name = self.intent(expired=False, attempts=api.MAX_ATTEMPTS, reason="attempts_exhausted")
		hold = self.reserve(name)
		self.assertFalse(api._projection(api._load(name))["can_retry"])
		self.assertEqual(self.sweep(), 1)
		self.assertEqual(self.held(*hold), ("Released", 0, 0))

	def test_outbox_reservation_minute_sweep_releases_a_missed_cancellation(self):
		# release_cancelled settles on the Cancelled transition; this hold missed it.
		hold = self.reserve(self.intent("Cancelled", expired=False))
		with (
			patch.object(api, "_enqueue"),
			patch.object(frappe.db, "rollback"),
			patch.object(frappe, "log_error") as log,
		):
			api.recover_intents()
		log.assert_not_called()
		self.assertEqual(self.held(*hold), ("Released", 0, 0))

	def test_outbox_reservation_submitted_intent_is_never_released(self):
		# Submitting is the irreversible boundary: the provider may have the message.
		hold = self.reserve(self.intent(submitted=True))
		self.assertEqual(self.sweep(), 0)
		self.assertEqual(self.held(*hold), ("Reserved", 2, 0))

	def test_outbox_reservation_consumed_hold_is_left_alone(self):
		name = self.intent()
		hold = self.reserve(name, state="Consumed")
		self.assertIsNone(api._dead_reservation(api._load(name)))
		self.assertEqual(self.sweep(), 0)
		self.assertEqual(self.held(*hold), ("Consumed", 0, 2))

	def test_outbox_reservation_people_and_notices_are_not_bot_budget(self):
		holds = [self.reserve(self.intent(origin=origin)) for origin in ("Human", "Automation")]
		self.assertEqual(self.sweep(), 0)
		for hold in holds:
			self.assertEqual(self.held(*hold), ("Reserved", 2, 0))

	def test_outbox_reservation_bot_intent_without_hold_is_not_counted(self):
		name = self.intent()
		self.assertIsNone(api._dead_reservation(api._load(name)))
		hold = self.reserve(self.intent())
		self.assertEqual(self.sweep(), 1)
		self.assertEqual(self.held(*hold), ("Released", 0, 0))

	def test_outbox_reservation_retry_refuses_the_expired_intent_first(self):
		name = self.intent()
		hold = self.reserve(name)
		self.assertEqual(api._eligibility(api._load(name)), "reply_expired")
		with self.assertRaises(frappe.ValidationError) as refused:
			api.retry_intent(name)
		self.assertIs(type(refused.exception), frappe.ValidationError)
		self.assertEqual((api._load(name).state, self.held(*hold)), ("Blocked", ("Reserved", 2, 0)))
		self.assertEqual(self.sweep(), 1)
		self.assertEqual(self.held(*hold), ("Released", 0, 0))

	def test_outbox_reservation_one_failed_release_does_not_stop_the_rest(self):
		from doco.docoutils.assistant import bot_budget

		failing, released = self.reserve(self.intent()), self.reserve(self.intent())
		settle = bot_budget.settle

		def flaky(name, **kwargs):
			if name == failing[0]:
				raise frappe.QueryDeadlockError("Fixture deadlock")
			return settle(name, **kwargs)

		with patch.object(bot_budget, "settle", side_effect=flaky):
			self.assertEqual(self.sweep(failures=1), 1)
		self.assertEqual(self.held(*failing), ("Reserved", 2, 0))
		self.assertEqual(self.held(*released), ("Released", 0, 0))

	def test_outbox_reservation_locked_rows_decide_not_the_candidate_query(self):
		name = self.intent()
		reservation, bucket = self.reserve(name)
		self.assertEqual(api._dead_reservation(api._load(name)), reservation)
		for field, value in (
			("origin", "Human"),
			("submitted_at", now_datetime()),
			("state", "Failed"),
			("expires_at", now_datetime() + timedelta(days=1)),
		):
			doc = api._load(name)
			doc.set(field, value)
			self.assertIsNone(api._dead_reservation(doc), field)
		load = api._load

		def settled_meanwhile(intent):
			# A cancellation or another sweep settled the hold after the candidate query.
			frappe.db.set_value(RESERVATION, reservation, "state", "Released")
			return load(intent)

		with patch.object(api, "_load", side_effect=settled_meanwhile):
			self.assertEqual(self.sweep(), 0)
		# Never settled twice: this sweep left the bucket alone.
		self.assertEqual(self.held(reservation, bucket), ("Released", 2, 0))


class TestWebchatOutbox(unittest.TestCase):
	def setUp(self):
		self.addCleanup(frappe.db.rollback)
		self.enterContext(patch.object(frappe.local, "conf", frappe._dict(frappe.conf)))
		frappe.conf.maintenance_mode = 0
		self.enterContext(
			patch.object(frappe, "session", frappe._dict(user="Administrator", data=frappe._dict()))
		)
		self.account, self.peer = secrets.token_hex(32), secrets.token_hex(32)
		profile, origin = "outbox-webchat-" + self.account[:10], "https://webchat.example.invalid"
		self.channel = webchat._mark(
			frappe.get_doc(
				{
					"doctype": webchat.CHANNEL,
					"name": self.account,
					"account_id": self.account,
					"label": "Fictional Webchat",
					"profile": profile,
					"public_origin": origin,
					"binding_key": webchat._key(profile, origin),
					"enabled": 1,
				}
			)
		).insert(ignore_permissions=True, set_name=self.account)
		created = now_datetime()
		session_name = secrets.token_hex(32)
		self.session = webchat._mark(
			frappe.get_doc(
				{
					"doctype": webchat.SESSION,
					"name": session_name,
					"channel": self.account,
					"peer_id": self.peer,
					"capability_hash": secrets.token_hex(32),
					"creation": created,
					"expires_at": created + timedelta(hours=24),
					"revoked": 0,
				}
			)
		).insert(ignore_permissions=True, set_name=session_name)
		self.conversation = control.get_or_create("Webchat", self.account, self.peer)
		control.apply_control(self.conversation.name, "take", 1, secrets.token_hex(16))

	def queue(self, text="Fictional support reply", request_id=None):
		return outbox.queue_message(
			self.conversation.name, 2, request_id or secrets.token_hex(16), {"type": "text", "text": text}
		)

	def worker(self, name, on_commit=None):
		original = frappe.db.rollback
		checkpoints = []
		count = 0

		def rollback(*args, **kwargs):
			nonlocal count
			if args or kwargs:
				return original(*args, **kwargs)
			count += 1
			if count == 1:
				frappe.db.savepoint("webchat_worker_fixture")
			else:
				original(save_point="webchat_worker_fixture")

		def commit():
			checkpoints.append(frappe.db.get_value(outbox.DOCTYPE, name, "state"))
			if on_commit:
				on_commit()

		with (
			patch.object(frappe.db, "rollback", side_effect=rollback),
			patch.object(frappe.db, "commit", side_effect=commit),
		):
			outbox.dispatch_intent(name)
		return checkpoints

	def test_one_local_commit_contains_message_and_accepted_intent(self):
		request = secrets.token_hex(16)
		first = self.queue("<b>Visible as plain text</b>", request)
		self.assertEqual(first["name"], self.queue("<b>Visible as plain text</b>", request)["name"])

		def committed():
			self.assertEqual(frappe.db.count(webchat.MESSAGE, {"conversation": self.conversation.name}), 1)

		self.assertEqual(self.worker(first["name"], committed), ["Accepted"])
		doc = outbox._load(first["name"])
		self.assertTrue(doc.provider_message_id.startswith("webchat."))
		self.assertEqual(doc.source_doctype, webchat.CHANNEL)
		self.assertEqual(self.worker(doc.name), [])
		history = threads.get_history(self.conversation.name)
		self.assertEqual(history["messages"][0]["content"], "<b>Visible as plain text</b>")
		self.assertEqual(history["messages"][0]["direction"], "out")
		self.assertIsNone(history["messages"][0]["attach"])
		self.assertTrue(history["conversation"]["send_available"])
		public = webchat._history(self.session, self.conversation.name)
		self.assertEqual(set(public["messages"][0]), {"id", "text", "direction", "created_at"})

	def test_local_failure_rolls_back_transcript_and_exposes_safe_retry(self):
		name = self.queue()["name"]
		original = webchat.deliver_local

		def fail_after_insert(*args):
			original(*args)
			raise RuntimeError("fictional storage failure")

		with patch.object(webchat, "deliver_local", side_effect=fail_after_insert):
			self.assertEqual(self.worker(name), ["Blocked"])
		doc = outbox._load(name)
		self.assertEqual((doc.reason_code, doc.attempts), ("webchat_storage_unavailable", 1))
		self.assertEqual(frappe.db.count(webchat.MESSAGE, {"conversation": self.conversation.name}), 0)
		self.assertEqual(outbox.retry_intent(name)["state"], "Queued")
		self.assertEqual(self.worker(name), ["Accepted"])
		self.assertEqual(outbox._load(name).attempts, 2)

	def test_lost_local_commit_acknowledgement_preserves_accepted(self):
		name = self.queue()["name"]
		# Model a commit which completed before its acknowledgement failed:
		# rollback has no remaining transaction to erase. Real crash proof is separate.
		with (
			patch.object(frappe.db, "rollback"),
			patch.object(frappe.db, "commit", side_effect=RuntimeError("lost ack")),
		):
			outbox.dispatch_intent(name)
		self.assertEqual(outbox._load(name).state, "Accepted")
		self.assertEqual(frappe.db.count(webchat.MESSAGE, {"conversation": self.conversation.name}), 1)

	def test_released_owner_cannot_deliver_queued_message(self):
		name = self.queue()["name"]
		control.apply_control(self.conversation.name, "release", 2, secrets.token_hex(16))
		self.assertEqual(self.worker(name), ["Cancelled"])
		self.assertEqual(frappe.db.count(webchat.MESSAGE, {"conversation": self.conversation.name}), 0)

	def test_disabled_channel_and_expired_session_block(self):
		first = self.queue()["name"]
		frappe.db.set_value(webchat.CHANNEL, self.account, "enabled", 0)
		self.assertEqual(self.worker(first), ["Blocked"])
		frappe.db.set_value(webchat.CHANNEL, self.account, "enabled", 1)
		second = self.queue()["name"]
		with patch.object(webchat, "now_datetime", return_value=now_datetime() + timedelta(hours=25)):
			self.assertEqual(self.worker(second), ["Blocked"])
		self.assertEqual(outbox._load(second).reason_code, "webchat_session_unavailable")

	def test_revocation_and_direct_delivery_do_not_publish(self):
		name = self.queue()["name"]
		with self.assertRaises(frappe.PermissionError):
			webchat.deliver_local(outbox._load(name), {"type": "text", "text": "Fictional support reply"})
		self.session.revoked = 1
		webchat._mark(self.session).save(ignore_permissions=True)
		self.assertEqual(self.worker(name), ["Blocked"])
		self.assertEqual(frappe.db.count(webchat.MESSAGE, {"conversation": self.conversation.name}), 0)

	def test_staff_channel_assignment_is_current_and_explicit(self):
		user = frappe.get_doc(
			{
				"doctype": "User",
				"email": "webchat-" + secrets.token_hex(6) + "@example.invalid",
				"first_name": "Webchat operator",
				"send_welcome_email": 0,
				"roles": [{"role": "Sales User"}],
			}
		).insert(ignore_permissions=True)
		with patch.object(frappe, "session", frappe._dict(user=user.name)):
			self.assertNotIn(self.account, {a["account_id"] for a in threads.list_accounts()["accounts"]})
			with self.assertRaises(frappe.PermissionError):
				threads.get_history(self.conversation.name)
		permission = frappe.get_doc(
			{
				"doctype": "User Permission",
				"user": user.name,
				"allow": webchat.CHANNEL,
				"for_value": self.account,
				"apply_to_all_doctypes": 1,
			}
		).insert(ignore_permissions=True)
		with patch.object(frappe, "session", frappe._dict(user=user.name)):
			self.assertIn(self.account, {a["account_id"] for a in threads.list_accounts()["accounts"]})
			self.assertEqual(
				threads.get_history(self.conversation.name)["conversation"]["name"], self.conversation.name
			)
		frappe.delete_doc("User Permission", permission.name, ignore_permissions=True)
		with (
			patch.object(frappe, "session", frappe._dict(user=user.name)),
			self.assertRaises(frappe.PermissionError),
		):
			threads.get_history(self.conversation.name)

	def test_only_exact_webchat_identities_and_plain_payloads_are_accepted(self):
		with self.assertRaises(frappe.ValidationError):
			control.conversation_key("Webchat", self.account, "5215550100999")
		with self.assertRaises(frappe.ValidationError):
			self.queue("a" * 2001)
		self.assertEqual(frappe.get_list(webchat.SESSION), [])
		self.assertEqual(frappe.get_list(webchat.MESSAGE), [])
