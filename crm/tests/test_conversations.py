"""Private visitor protocol: isolated SQL, rollback-only fixtures, no transport."""

import importlib.util
import json
import sys
import time
import types
import unittest
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from io import BytesIO
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

import frappe
from frappe.model.document import Document
from frappe.tests import IntegrationTestCase
from frappe.utils import CallbackManager, convert_utc_to_system_timezone, now_datetime
from werkzeug.exceptions import HTTPException
from werkzeug.test import EnvironBuilder
from werkzeug.wrappers import Request

from crm.api import conversation_activity as activity
from crm.api import conversation_signals as signals
from crm.api import conversation_threads as api_conversation_threads
from crm.api import conversations as api_conversations
from crm.api import conversations as control
from crm.api import webchat as api
from crm.api.whatsapp import (
	_wa_message_fields,
	create_whatsapp_message,
	enrich_whatsapp_messages,
	get_from_name,
	on_update,
)
from crm.conversation_scope import assert_customer_peer
from crm.tests.test_whatsapp import WhatsAppReadFixture

REAL_RATE = api._rate


def _jpeg(size=(16, 16)):
	"""A real small JPEG (Frappe opens a photo when it stores it)."""
	from PIL import Image

	out = BytesIO()
	Image.new("RGB", size, (200, 180, 120)).save(out, "JPEG")
	return out.getvalue()


class TestWebchat(unittest.TestCase):
	def setUp(self):
		self.point = "webchat_" + uuid4().hex
		frappe.db.savepoint(self.point)
		self.addCleanup(lambda: frappe.db.rollback(save_point=self.point))
		self.enterContext(patch.object(frappe.local, "session", frappe._dict(user="Administrator")))
		self.enterContext(
			patch("requests.sessions.Session.request", side_effect=AssertionError("Transport forbidden"))
		)
		self.enterContext(patch("frappe.sendmail", side_effect=AssertionError("Mail forbidden")))
		self.enterContext(patch("frappe.enqueue", side_effect=AssertionError("Queue forbidden")))
		self.realtime = self.enterContext(patch("frappe.publish_realtime"))
		self.rate = self.enterContext(patch.object(api, "_rate"))
		self.channel = self.configure()
		self.other = self.configure()
		self.first = self.rpc("bootstrap", channel_id=self.channel["account_id"])
		self.capability = self.first["capability"]
		self.realtime.reset_mock()

	def configure(self, **overrides):
		return api.configure_channel(
			**{
				"label": "Fictional Webchat",
				"profile": "fictional-" + uuid4().hex,
				"public_origin": "https://fictional.example.invalid",
				"enabled": 1,
				**overrides,
			}
		)

	@contextmanager
	def request(
		self,
		body,
		*,
		raw=None,
		method="POST",
		query_string="",
		mimetype="application/json",
		endpoint="history",
		capability=None,
	):
		request = Request(
			EnvironBuilder(
				path="/api/method/crm.api.webchat." + endpoint,
				method=method,
				headers={"Authorization": "Bearer " + capability} if capability else {},
				data=raw if raw is not None else json.dumps(body).encode(),
				content_type=mimetype,
				query_string=query_string,
				environ_base={"REMOTE_ADDR": "192.0.2.88"},
			).get_environ()
		)
		with (
			patch.object(frappe.local, "request", request, create=True),
			patch.object(frappe.local, "form_dict", frappe._dict(body), create=True),
			patch.object(frappe.local, "response_headers", {}, create=True),
			patch.object(frappe.local, "session", frappe._dict(user="Guest")),
			patch.object(frappe.local, "webchat_authority", None, create=True),
		):
			yield request

	def rpc(self, method, **arguments):
		capability = arguments.pop("capability", None)
		with self.request(arguments, endpoint=method, capability=capability):
			api.prepare_request()
			return getattr(api, method)(**arguments)

	JPEG = _jpeg()

	@contextmanager
	def upload_request(self, fields, content, *, capability=None):
		data = dict(fields)
		if content is not None:
			data["file"] = (BytesIO(content), "IMG 0001 (1).jpg")
		request = Request(
			EnvironBuilder(
				path="/api/method/crm.api.webchat.upload",
				method="POST",
				headers={"Authorization": "Bearer " + capability} if capability else {},
				data=data,
				environ_base={"REMOTE_ADDR": "192.0.2.88"},
			).get_environ()
		)
		with (
			patch.object(frappe.local, "request", request, create=True),
			patch.object(frappe.local, "form_dict", frappe._dict(fields), create=True),
			patch.object(frappe.local, "response_headers", {}, create=True),
			patch.object(frappe.local, "session", frappe._dict(user="Guest")),
			patch.object(frappe.local, "webchat_authority", None, create=True),
		):
			yield request

	def upload(self, content=None, request_id=None, capability=None):
		fields = {"channel_id": self.channel["account_id"], "request_id": request_id or uuid4().hex}
		with self.upload_request(
			fields, self.JPEG if content is None else content, capability=capability or self.capability
		):
			api.prepare_request()
			return api.upload(**fields)

	def media(self, message_id, capability=None):
		return self.rpc(
			"media",
			capability=capability or self.capability,
			channel_id=self.channel["account_id"],
			message_id=message_id,
		)

	def test_upload_keeps_a_private_file_of_its_own_message_shown_to_the_visitor_and_staff(self):
		first = self.upload(request_id="photo")
		message = first["message"]
		self.assertEqual((message["text"], message["attachment"]), ("", {"kind": "image"}))
		self.assertFalse(first["replayed"])
		row = frappe.db.get_value(
			api.MESSAGE, message["id"], ["text", "content_type", "attach"], as_dict=True
		)
		self.assertEqual((row.text or "", row.content_type), ("", "image"))
		files = frappe.get_all(
			"File",
			filters={"attached_to_doctype": api.MESSAGE, "attached_to_name": message["id"]},
			fields=["file_url", "is_private"],
		)
		self.assertEqual([(f.file_url, f.is_private) for f in files], [(row.attach, 1)])
		self.assertTrue(row.attach.startswith("/private/files/webchat-"))
		# The same request again is a replay; another file under it is refused.
		self.assertTrue(self.upload(request_id="photo")["replayed"])
		self.failure(417, lambda: self.upload(self.JPEG + b"changed", request_id="photo"))
		self.assertEqual(frappe.db.count("File", {"attached_to_name": message["id"]}), 1)
		history = self.rpc("history", capability=self.capability, channel_id=self.channel["account_id"])
		self.assertEqual(history["messages"][-1]["attachment"], {"kind": "image"})
		# what the site stored (Frappe may re-encode a photo), served as it is and typed by its bytes
		kept = frappe.get_doc("File", {"attached_to_name": message["id"]}).get_content()
		self.assertEqual(api.file_kind(kept), "image/jpeg")
		served = self.media(message["id"])
		self.assertEqual((served.mimetype, served.get_data()), ("image/jpeg", kept))
		self.assertEqual(served.headers["X-Content-Type-Options"], "nosniff")
		# Another visitor of the same channel never reads it.
		another = self.rpc("bootstrap", channel_id=self.channel["account_id"])["capability"]
		self.failure(403, lambda: self.media(message["id"], capability=another))
		# Staff read it through the conversation's own authorization, typed by its bytes.
		thread = api_conversation_threads.get_history(self.conversation())["messages"][-1]
		self.assertEqual((thread["content_type"], thread["content"]), ("image", "Imagen"))
		self.assertTrue(thread["attach"].startswith("/api/method/crm.api.conversation_threads.webchat_file?"))
		staff = api_conversation_threads.webchat_file(self.conversation(), message["id"])
		self.assertEqual(staff.get_data(), kept)
		with self.assertRaises(frappe.PermissionError):
			api_conversation_threads.webchat_file(self.conversation(), self.send()["message"]["id"])

	def test_upload_refuses_another_type_a_large_file_a_closed_switch_and_a_foreign_session(self):
		stored = frappe.db.count("File", {"attached_to_doctype": api.MESSAGE})
		cases = [
			(415, "file_type", lambda: self.upload(b"<svg onload=alert(1)>")),
			(415, "file_type", lambda: self.upload(b"GIF89a fictional")),
			# its first bytes say JPEG or PDF, but it does not open as one
			(415, "file_type", lambda: self.upload(b"\xff\xd8\xff\xe0 fictional broken photo")),
			(415, "file_type", lambda: self.upload(b"%PDF-1.4 fictional broken document")),
			(413, "file_too_large", lambda: self.upload(b"%PDF-" + b"0" * api.MAX_FILE_BYTES)),
			(403, "session_unavailable", lambda: self.upload(capability="x" * 43)),
		]
		for status, reason, call in cases:
			with self.subTest(reason=reason):
				self.assertEqual(self.failure(status, call)["reason"], reason)
		with self.upload_request(
			{"channel_id": self.channel["account_id"], "request_id": "two"}, None, capability=self.capability
		):
			api.prepare_request()
			self.failure(417, lambda: api.upload(channel_id=self.channel["account_id"], request_id="two"))
		with patch.object(api, "MAX_FILE_PIXELS", 255):
			self.assertEqual(self.failure(413, lambda: self.upload())["reason"], "file_too_large")
		api.set_attachments(self.channel["account_id"], False)
		self.assertFalse(
			self.rpc(
				"get_channel", profile=self.channel["profile"], public_origin=self.channel["public_origin"]
			)["attachments"]
		)
		self.assertEqual(self.failure(409, lambda: self.upload())["reason"], "attachments_off")
		self.assertEqual(frappe.db.count("File", {"attached_to_doctype": api.MESSAGE}), stored)
		self.assertEqual(frappe.db.count(api.MESSAGE, {"session": self.session().name}), 0)

	def test_upload_session_limit_holds(self):
		self.rate.side_effect = lambda kind, identity, limit, seconds=60: (
			REAL_RATE(kind, identity, limit, seconds) if kind == "upload" else None
		)
		for index in range(6):
			self.upload(self.JPEG + bytes([index]))
		self.assertEqual(
			self.failure(429, lambda: self.upload(self.JPEG + b"seventh"))["reason"], "rate_limited"
		)

	def test_upload_channel_day_of_bytes_holds(self):
		with patch.object(api, "CHANNEL_FILE_BYTES_A_DAY", 2 * (len(self.JPEG) + 1)):
			self.upload(self.JPEG + b"1")
			self.upload(self.JPEG + b"2", request_id="second")
			# a replay stores nothing and spends nothing
			self.assertTrue(self.upload(self.JPEG + b"2", request_id="second")["replayed"])
			self.assertEqual(
				self.failure(429, lambda: self.upload(self.JPEG + b"3"))["reason"], "rate_limited"
			)
		self.assertEqual(frappe.db.count(api.MESSAGE, {"session": self.session().name}), 2)

	def test_old_files_leave_the_site_unless_an_app_still_uses_them(self):
		old, kept = (self.upload(self.JPEG + bytes([n]))["message"]["id"] for n in (1, 2))
		recent = self.upload(self.JPEG + b"3")["message"]["id"]
		for name in (old, kept):
			frappe.db.set_value(
				api.MESSAGE,
				name,
				"creation",
				now_datetime() - timedelta(days=api.FILE_DAYS + 1),
				update_modified=False,
			)
		real_hooks, real_attr = frappe.get_hooks, frappe.get_attr
		asked = []

		def in_use(names):
			asked.extend(names)
			return [kept]

		with (
			patch.object(
				frappe,
				"get_hooks",
				lambda hook=None, *a, **k: ["fictional.in_use"]
				if hook == api.FILE_IN_USE_HOOK
				else real_hooks(hook, *a, **k),
			),
			patch.object(
				frappe, "get_attr", lambda path: in_use if path == "fictional.in_use" else real_attr(path)
			),
			# Frappe's delete queues its dynamic-link cleanup
			patch("frappe.enqueue"),
		):
			api.purge_old_files()
		self.assertEqual(sorted(asked), sorted([old, kept]))
		self.assertFalse(frappe.db.get_value(api.MESSAGE, old, "attach"))
		self.assertEqual(frappe.db.count("File", {"attached_to_name": old}), 0)
		for name in (kept, recent):
			self.assertTrue(frappe.db.get_value(api.MESSAGE, name, "attach"))
			self.assertEqual(frappe.db.count("File", {"attached_to_name": name}), 1)
		# staff still see what it was; the visitor's own copy is gone
		thread = {m["id"]: m for m in api_conversation_threads.get_history(self.conversation())["messages"]}
		self.assertEqual(
			(thread[old]["content_type"], thread[old]["content"], thread[old]["attach"]),
			("image", "Imagen", None),
		)
		self.assertTrue(thread[kept]["attach"])
		self.failure(403, lambda: self.media(old))

	def send(self, text="Fictional customer text", request_id=None, **overrides):
		return self.rpc(
			"send",
			**{
				"capability": self.capability,
				"channel_id": self.channel["account_id"],
				"text": text,
				"request_id": request_id or uuid4().hex,
				**overrides,
			},
		)

	def failure(self, status, callback):
		with self.assertRaises(HTTPException) as caught:
			callback()
		response = caught.exception.get_response()
		self.assertEqual(response.status_code, status)
		self.assertEqual(response.headers["Cache-Control"], "private, no-store")
		self.assertNotIn(self.capability, response.get_data(as_text=True))
		return response.get_json()

	def session(self):
		return frappe.get_doc(api.SESSION, {"capability_hash": api._hash(self.capability)})

	def conversation(self):
		session = self.session()
		return control.conversation_key("Webchat", session.channel, session.peer_id)

	def test_bootstrap_private_random_identity_and_no_conversation(self):
		session = self.session()
		self.assertEqual(len(self.capability), 43)
		self.assertEqual(len(session.peer_id), 64)
		self.assertNotEqual(session.peer_id, session.name)
		self.assertNotIn(self.capability, json.dumps(session.as_dict(), default=str))
		self.assertTrue(self.first["expires_at"].endswith("Z"))
		self.assertEqual(session.expires_at - session.creation, timedelta(hours=24))
		self.assertFalse(frappe.db.exists(control.DOCTYPE, self.conversation()))
		self.assertEqual(
			self.rpc("history", capability=self.capability, channel_id=session.channel),
			{"messages": [], "next_cursor": None, "control_state": None},
		)

	def test_expiry_is_twenty_four_elapsed_hours_across_dst(self):
		with patch.object(api, "get_system_timezone", return_value="America/New_York"):
			created = datetime(2026, 3, 7, 12)
			expiry = api._expiry(created)
			self.assertEqual(expiry, datetime(2026, 3, 8, 13))
			self.assertEqual(api._public_time(expiry), "2026-03-08T17:00:00Z")

	def test_first_message_replay_plain_text_and_no_identity_side_effect(self):
		before = {dt: frappe.db.count(dt) for dt in ("CRM Inquiry", "CRM Lead", "Contact")}
		original = "<script>alert('literal')</script> & plain\ntext"
		first = self.send(original, "same")
		second = self.send(original, "same")
		self.assertFalse(first["replayed"])
		self.assertTrue(second["replayed"])
		self.assertEqual(first["message"], second["message"])
		self.assertEqual(first["message"]["text"], original)
		self.assertEqual(set(first["message"]), {"id", "text", "direction", "created_at"})
		doc = frappe.get_doc(control.DOCTYPE, self.conversation())
		self.assertEqual((doc.control_state, doc.bot_enabled, doc.human_owner), ("Human", 0, None))
		self.assertFalse(doc.reference_doctype or doc.reference_name)
		self.assertEqual(frappe.db.count(api.MESSAGE, {"session": self.session().name}), 1)
		self.assertEqual(before, {dt: frappe.db.count(dt) for dt in before})
		self.failure(417, lambda: self.send("changed", "same"))

	def test_channel_and_session_isolation(self):
		first = self.send()
		self.failure(
			403, lambda: self.rpc("history", capability=self.capability, channel_id=self.other["account_id"])
		)
		another = self.rpc("bootstrap", channel_id=self.channel["account_id"])
		empty = self.rpc("history", capability=another["capability"], channel_id=self.channel["account_id"])
		self.assertEqual(empty["messages"], [])
		self.failure(
			417,
			lambda: self.rpc(
				"history",
				capability=another["capability"],
				channel_id=self.channel["account_id"],
				cursor=first["message"]["id"],
			),
		)

	def test_optional_commerce_absence_cannot_create_context_or_break_chat(self):
		# Double only the adapter's optional capability discovery. The actual
		# installed app graph and native hooks remain intact; standalone site
		# acceptance is a separate cohort, not claimed by this full-graph test.
		with patch("crm.api.webchat_commerce.get_installed_apps", return_value=["frappe", "crm"]):
			self.failure(
				417,
				lambda: self.rpc(
					"share_order",
					capability=self.capability,
					channel_id=self.channel["account_id"],
					order_token="a" * 36,
				),
			)
			self.assertFalse(frappe.db.exists(control.DOCTYPE, self.conversation()))
			self.assertEqual(self.send()["message"]["direction"], "Incoming")

	def test_account_share_without_commerce_or_with_a_bad_token_changes_nothing(self):
		with patch("crm.api.webchat_commerce.get_installed_apps", return_value=["frappe", "crm"]):
			self.failure(
				417,
				lambda: self.rpc(
					"share_account",
					capability=self.capability,
					channel_id=self.channel["account_id"],
					account_token="a" * 40,
				),
			)
		self.assertFalse(frappe.db.exists(control.DOCTYPE, self.conversation()))
		for token in ("", "a" * 201, 7):
			self.failure(
				417,
				lambda token=token: self.rpc(
					"share_account",
					capability=self.capability,
					channel_id=self.channel["account_id"],
					account_token=token,
				),
			)
		self.assertFalse(frappe.db.exists(control.DOCTYPE, self.conversation()))

	def test_expired_revoked_and_disabled_fail_closed(self):
		session = self.session()
		with patch.object(api, "now_datetime", return_value=session.expires_at):
			self.failure(403, lambda: self.send())
		args = {"capability": self.capability, "channel_id": session.channel}
		self.assertEqual(self.rpc("revoke", **args), {"revoked": True})
		self.assertEqual(self.rpc("revoke", **args), {"revoked": True})
		self.failure(403, lambda: self.rpc("history", **args))
		frappe.db.set_value(api.CHANNEL, self.other["account_id"], "enabled", 0)
		self.failure(403, lambda: self.rpc("bootstrap", channel_id=self.other["account_id"]))

	def test_closed_prior_replay_allowed_new_send_refused_paused_preserved(self):
		first = self.send(request_id="old")
		name = self.conversation()
		frappe.db.set_value(control.DOCTYPE, name, "control_state", "Closed")
		self.assertTrue(self.send(request_id="old")["replayed"])
		self.failure(417, lambda: self.send(request_id="new"))
		frappe.db.set_value(control.DOCTYPE, name, "control_state", "Paused")
		self.assertEqual(self.send()["control_state"], "Paused")
		self.assertEqual(first["message"]["direction"], "Incoming")

	def test_customer_message_retires_only_current_bot_and_replay_is_inert(self):
		self.send()
		name = self.conversation()
		frappe.db.set_value(control.DOCTYPE, name, {"control_state": "Bot", "bot_enabled": 1})
		first = self.send(request_id="reply")
		self.assertEqual(first["control_state"], "Human")
		current = frappe.db.get_value(control.DOCTYPE, name, ["generation", "bot_enabled"], as_dict=True)
		self.assertEqual(current.bot_enabled, 0)
		count = frappe.db.count(control.EVENT, {"conversation": name})
		self.send(request_id="reply")
		self.assertEqual(frappe.db.count(control.EVENT, {"conversation": name}), count)
		self.assertEqual(frappe.db.get_value(control.DOCTYPE, name, "generation"), current.generation)

	def test_message_and_control_failure_rollback_together(self):
		point = "atomic_" + uuid4().hex
		frappe.db.savepoint(point)
		with patch.object(
			control, "internal_webchat_customer_reply", side_effect=RuntimeError("fictional database failure")
		):
			result = self.failure(503, lambda: self.send())
		self.assertEqual(result["reason"], "temporarily_unavailable")
		# HTTP application owns rollback; the service performs no transaction boundary.
		self.assertTrue(frappe.db.exists(control.DOCTYPE, self.conversation()))
		frappe.db.rollback(save_point=point)
		self.assertFalse(frappe.db.exists(control.DOCTYPE, self.conversation()))
		self.assertEqual(frappe.db.count(api.MESSAGE, {"session": self.session().name}), 0)

	def test_history_keyset_traverses_more_than_fifty_without_duplicates(self):
		ids = {self.send(request_id="page-" + str(index))["message"]["id"] for index in range(53)}
		first = self.rpc("history", capability=self.capability, channel_id=self.channel["account_id"])
		self.assertEqual(len(first["messages"]), 50)
		second = self.rpc(
			"history",
			capability=self.capability,
			channel_id=self.channel["account_id"],
			cursor=first["next_cursor"],
		)
		self.assertEqual(len(second["messages"]), 3)
		self.assertIsNone(second["next_cursor"])
		self.assertEqual({row["id"] for row in first["messages"] + second["messages"]}, ids)

	def test_generic_read_and_mutation_denial_including_administrator(self):
		message = self.send()["message"]["id"]
		for user in ("Guest", "Administrator"):
			with patch.object(frappe.local, "session", frappe._dict(user=user)):
				for dt, name in ((api.SESSION, self.session().name), (api.MESSAGE, message)):
					self.assertFalse(frappe.get_doc(dt, name).has_permission("read"))
					from frappe.client import get

					with self.assertRaises(frappe.PermissionError):
						get(dt, name)
					try:
						self.assertEqual(frappe.get_list(dt), [])
					except frappe.PermissionError:
						pass
					with self.assertRaises(frappe.PermissionError):
						frappe.get_doc(dt, name).check_permission("read")
		doc = frappe.get_doc(api.MESSAGE, message)
		doc.flags.crm_webchat_service = "forged"
		doc.text = "changed"
		with self.assertRaises(frappe.PermissionError):
			doc.save(ignore_permissions=True)
		session = self.session()
		session.revoked = 1
		with self.assertRaises(frappe.PermissionError):
			session.save(ignore_permissions=True)

	def test_generic_list_api_uses_actual_production_mode_privacy_hooks(self):
		from frappe.client import get_list

		self.send()
		with patch.object(frappe.local, "conf", frappe._dict(frappe.conf)):
			frappe.conf.developer_mode = 0
			hooks = frappe.get_hooks("permission_query_conditions")
			for doctype in (api.SESSION, api.MESSAGE):
				self.assertTrue(hooks.get(doctype), "Privacy hooks must be published before guest rollout")
				self.assertEqual(get_list(doctype), [])

	def test_manager_binding_immutable_current_revision_default_off(self):
		new = self.configure(enabled=0)
		self.assertFalse(
			self.rpc("get_channel", profile=new["profile"], public_origin=new["public_origin"])["available"]
		)
		with self.assertRaises(frappe.ValidationError):
			self.configure(profile=new["profile"], public_origin=new["public_origin"])
		args = {
			"label": new["label"],
			"profile": new["profile"],
			"public_origin": new["public_origin"],
			"enabled": "1",
			"channel_id": new["account_id"],
			"expected_modified": new["modified"],
		}
		result = api.configure_channel(**args)
		self.assertEqual(result["enabled"], 1)
		with self.assertRaises(frappe.ValidationError):
			api.configure_channel(**{**args, "expected_modified": "stale"})
		with self.assertRaises(frappe.ValidationError):
			api.configure_channel(
				**{
					**args,
					"expected_modified": result["modified"],
					"public_origin": "https://different.example.invalid",
				}
			)
		with (
			patch.object(frappe.local, "session", frappe._dict(user="Guest")),
			self.assertRaises(frappe.PermissionError),
		):
			api.configure_channel(**args)

	def test_manager_saved_channel_listing_safe_bounded_and_current(self):
		listed = api.list_channels()
		self.assertLessEqual(len(listed["channels"]), 100)
		self.assertIsInstance(listed["has_more"], bool)
		own = next(row for row in listed["channels"] if row["account_id"] == self.channel["account_id"])
		self.assertEqual(
			set(own),
			{"account_id", "label", "profile", "public_origin", "enabled", "modified", "allow_attachments"},
		)
		self.assertEqual(own["allow_attachments"], 1)
		changed = api.configure_channel(
			label="Updated fictional label",
			profile=own["profile"],
			public_origin=own["public_origin"],
			enabled=0,
			channel_id=own["account_id"],
			expected_modified=own["modified"],
		)
		self.assertEqual(changed["enabled"], 0)
		with (
			patch.object(frappe.local, "session", frappe._dict(user="Guest")),
			self.assertRaises(frappe.PermissionError),
		):
			api.list_channels()
		with patch.object(frappe.db, "get_value", return_value=0), self.assertRaises(frappe.PermissionError):
			api.list_channels()

	def test_core_private_document_reads_denied_and_native_mutations_still_work(self):
		from frappe.client import get

		from crm.api import outbox

		self.send()
		name = self.conversation()
		with patch.object(frappe.local, "conf", frappe._dict(frappe.conf)):
			frappe.conf.maintenance_mode = 0
			control.apply_control(name, "take", 1, uuid4().hex)
			intent = outbox.queue_message(
				name, 2, uuid4().hex, {"type": "text", "text": "Private fictional reply"}
			)
		event = frappe.db.get_value(control.EVENT, {"conversation": name}, "name")
		for dt, key in ((control.DOCTYPE, name), (control.EVENT, event), (outbox.DOCTYPE, intent["name"])):
			doc = frappe.get_doc(dt, key)  # Trusted broker loads remain available.
			self.assertFalse(doc.has_permission("read"))
			with self.assertRaises(frappe.PermissionError):
				get(dt, key)
			self.assertEqual(frappe.get_list(dt), [])
		outbox.cancel_intent(intent["name"])
		self.assertEqual(frappe.db.get_value(outbox.DOCTYPE, intent["name"], "state"), "Cancelled")

	def test_message_refresh_is_after_commit_exact_authorized_user_id_only(self):
		self.send(request_id="unowned")
		self.realtime.assert_not_called()
		name = self.conversation()
		control.apply_control(name, "take", 1, uuid4().hex)
		self.realtime.reset_mock()
		self.send(request_id="owned")
		self.realtime.assert_called_once_with(
			"crm_conversation_updated", {"name": name}, user="Administrator", after_commit=True
		)
		self.realtime.reset_mock()
		self.send(request_id="owned")
		self.realtime.assert_not_called()
		with patch.object(control, "_authorize", side_effect=frappe.PermissionError):
			self.send(request_id="revoked-listener")
		self.realtime.assert_not_called()

	def test_raw_boundary_rejects_extra_duplicate_query_size_and_nonfinite(self):
		args = {"channel_id": self.channel["account_id"]}
		cases = [
			dict(raw=json.dumps({**args, "peer_id": "a" * 64}).encode()),
			dict(raw=b'{"capability":"one","capability":"two"}'),
			dict(query_string="capability=forbidden"),
			dict(raw=b" " * (api.MAX_BODY_BYTES + 1)),
			dict(raw=b'{"capability":NaN}'),
			dict(method="GET"),
			dict(mimetype="text/plain"),
		]
		for options in cases:
			with (
				self.subTest(options=list(options)),
				self.request(args, capability=self.capability, **options),
			):
				self.failure(417, lambda: (api.prepare_request(), api.history(**args)))
		self.failure(417, lambda: self.send("x" * 2001))
		self.failure(417, lambda: self.send("\x00"))

	def test_unexpected_failure_scrubs_diagnostics_and_never_exposes_exception(self):
		args = {"channel_id": self.channel["account_id"]}
		with (
			self.request(args, capability=self.capability) as request,
			patch.object(api, "_public_rate", side_effect=RuntimeError("private diagnostic")),
		):
			api.prepare_request()
			request.get_json()  # Exercise both Werkzeug raw and JSON caches.
			result = self.failure(503, lambda: api.history(**args))
			self.assertEqual(request.get_json(), {})
			self.assertNotIn(self.capability, request.get_data(as_text=True))
			self.assertNotIn(self.capability, repr(frappe.form_dict))
			self.assertNotIn("private diagnostic", repr(result))

	def test_header_is_consumed_before_frappe_auth_and_authority_is_request_bound(self):
		from frappe.auth import validate_auth

		args = {"channel_id": self.channel["account_id"]}
		with self.request(args, capability=self.capability) as request:
			api.prepare_request()
			self.assertIsNone(request.headers.get("Authorization"))
			validate_auth()
			self.assertEqual(frappe.session.user, "Guest")
			first = api._request_authority()
			self.assertNotIn(self.capability, repr(first))
		with self.request(args), patch.object(frappe.local, "webchat_authority", first):
			self.failure(403, lambda: api.history(**args))
		self.failure(403, lambda: self.rpc("history", **args))
		with self.request({**args, "capability": "forbidden-in-json"}, capability=self.capability):
			api.prepare_request()
			self.failure(417, lambda: api.history(**args))

	def test_actual_recorder_captured_metadata_is_excluded_without_global_change(self):
		from frappe.recorder import Recorder

		args = {"channel_id": self.channel["account_id"]}
		with self.request(args, capability=self.capability) as request:
			recorder = object.__new__(Recorder)
			recorder.headers, recorder.form_dict = dict(request.headers), frappe.form_dict
			recorder.calls, recorder.events = [], []
			recorder.profiler, recorder.patched_databases, recorder._recording = None, [], True
			with (
				patch.object(frappe.local, "_recorder", recorder, create=True),
				patch.object(frappe.cache, "hset") as persist,
				patch.object(frappe.client_cache, "set_value") as global_config,
			):
				api.prepare_request()
				self.assertFalse(recorder._recording)
				self.assertNotIn(
					self.capability, json.dumps({"headers": recorder.headers, "form": recorder.form_dict})
				)
				recorder.dump()  # Actual installed Recorder.dump exits before persistence.
				persist.assert_not_called()
				global_config.assert_not_called()
				self.assertEqual(api.history(**args)["messages"], [])

	def test_recorder_exclusion_failure_refuses_request_with_static_error(self):
		from unittest.mock import Mock

		recorder = Mock(headers={}, form_dict={}, calls=[], events=[])
		recorder.cleanup.side_effect = RuntimeError("debug cleanup unavailable")
		with (
			self.request({"channel_id": self.channel["account_id"]}, capability=self.capability),
			patch.object(frappe.local, "_recorder", recorder, create=True),
		):
			self.failure(503, api.prepare_request)
			self.assertEqual(recorder.headers, {})

	def test_malformed_json_normal_snapshot_and_sentry_headers_omit_capability(self):
		from frappe.app import make_form_dict
		from frappe.utils.error import get_error_metadata
		from sentry_sdk.integrations.wsgi import _make_wsgi_event_processor

		with self.request({}, capability=self.capability, raw=b'{"channel_id":') as request:
			try:
				make_form_dict(request)
			except frappe.DataError:
				snapshot = frappe.get_traceback(with_context=True)
				metadata = get_error_metadata()
			else:
				self.fail("Malformed JSON must be rejected before endpoint dispatch")
			self.assertNotIn(self.capability, snapshot)
			self.assertNotIn(self.capability, metadata)
			event = _make_wsgi_event_processor(request.environ, False)({}, {})
			self.assertNotIn(self.capability, json.dumps(event, default=str))

	def test_redis_quota_and_outage_are_fail_closed_hashed(self):
		with patch.object(frappe.cache, "eval", return_value=1) as counter:
			REAL_RATE("visitor", self.capability, 30)
			self.assertNotIn(self.capability, repr(counter.call_args))
		for result in (31, None, "1"):
			with (
				patch.object(frappe.cache, "eval", return_value=result),
				self.assertRaises(frappe.RateLimitExceededError),
			):
				REAL_RATE("visitor", self.capability, 30)
		with (
			patch.object(frappe.cache, "eval", side_effect=RuntimeError("Redis unavailable")),
			self.assertRaises(frappe.RateLimitExceededError),
		):
			REAL_RATE("visitor", self.capability, 30)

	def test_shared_egress_budget_does_not_replace_tighter_channel_limit(self):
		channel = self.channel["account_id"]
		with self.request({"channel_id": channel}, endpoint="bootstrap"):
			self.rate.reset_mock()
			api._public_rate(channel, "bootstrap")
			from unittest.mock import call

			self.assertEqual(
				self.rate.call_args_list,
				[
					call("ip", "192.0.2.88", 6000),
					call("channel", channel, 600),
					call("bootstrap_ip", "192.0.2.88", 3000, 3600),
					call("bootstrap_channel", channel, 300, 3600),
				],
			)

			def bounded(kind, identity, limit, seconds=60):
				if kind == "bootstrap_channel":
					raise frappe.RateLimitExceededError("Channel limit reached")

			self.rate.side_effect = bounded
			with self.assertRaises(frappe.RateLimitExceededError):
				api._public_rate(channel, "bootstrap")

	def test_payload_and_local_dispatch_guard_first(self):
		session = self.session()
		expected = b'{"text":"literal <b>","type":"text"}'
		self.assertEqual(
			api.validate_payload(
				{"type": "text", "text": "literal <b>"}, account_id=session.channel, peer_id=session.peer_id
			),
			expected,
		)
		with self.assertRaises(ValueError):
			api.validate_payload(
				{"type": "text", "text": "x", "reference_name": "secret"},
				account_id=session.channel,
				peer_id=session.peer_id,
			)
		from crm.api import outbox

		intent = frappe._dict(
			name=uuid4().hex,
			provider="Webchat",
			account_id=session.channel,
			peer_id=session.peer_id,
			conversation=self.conversation(),
			conversation_generation=1,
		)
		with (
			patch.object(outbox, "require_dispatch", side_effect=frappe.PermissionError),
			patch.object(api, "current_session") as lookup,
		):
			with self.assertRaises(frappe.PermissionError):
				api.deliver_local(intent, {"type": "text", "text": "guarded"})
			lookup.assert_not_called()

	def test_local_delivery_is_stable_one_row_and_has_no_transaction_boundary(self):
		self.send()
		session = self.session()
		intent = frappe._dict(
			name=uuid4().hex,
			provider="Webchat",
			account_id=session.channel,
			peer_id=session.peer_id,
			conversation=self.conversation(),
			conversation_generation=1,
		)
		from crm.api import outbox

		with (
			patch.object(outbox, "require_dispatch") as guard,
			patch.object(frappe.db, "commit") as commit,
			patch.object(frappe.db, "rollback") as rollback,
		):
			first = api.deliver_local(intent, {"type": "text", "text": "Fictional staff reply"})
			second = api.deliver_local(intent, {"type": "text", "text": "Fictional staff reply"})
			self.assertEqual(first, second)
			self.assertEqual(first["state"], "Accepted")
			self.assertEqual(guard.call_count, 2)
			commit.assert_not_called()
			rollback.assert_not_called()
		self.assertEqual(frappe.db.count(api.MESSAGE, {"session": session.name, "direction": "Outgoing"}), 1)

	def test_queue_contention_has_distinct_static_pending_without_transaction_reset(self):
		from crm.api import outbox

		self.send()
		name = self.conversation()
		with (
			patch.object(control, "_load", side_effect=frappe.QueryDeadlockError("private SQL diagnostic")),
			patch.object(frappe.db, "commit") as commit,
			patch.object(frappe.db, "rollback") as rollback,
		):
			with self.assertRaises(outbox.ReplyRequestPending) as pending:
				outbox.queue_message(
					name, 1, "unchanged-id", {"type": "text", "text": "Fictional frozen reply"}
				)
			self.assertEqual(
				str(pending.exception), "Request could not be confirmed. Check the same request again."
			)
			self.assertEqual(pending.exception.http_status_code, 409)
			commit.assert_not_called()
			rollback.assert_not_called()
		with patch.object(control, "_load", side_effect=frappe.TimestampMismatchError("generation changed")):
			with self.assertRaises(frappe.TimestampMismatchError):
				outbox.queue_message(
					name, 1, "unchanged-id", {"type": "text", "text": "Fictional frozen reply"}
				)


class TestConversations(IntegrationTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		frappe.set_user("Administrator")
		for name in (
			api_conversations.DOCTYPE,
			api_conversations.EVENT,
			"WhatsApp Account",
			"Meta Webhook Receipt",
		):
			if not frappe.db.exists("DocType", name):
				raise RuntimeError(
					"Install controlled conversation schemas on the isolated lab first: " + name
				)
		cls.prefix = "conversation-" + uuid4().hex[:10]
		cls.users = {}
		with patch("frappe.sendmail"):
			for label, role in (
				("one", "Sales User"),
				("two", "Sales User"),
				("manager", "Sales Manager"),
				("outsider", "Sales User"),
			):
				name = f"{cls.prefix}-{label}@example.invalid"
				frappe.get_doc(
					{
						"doctype": "User",
						"email": name,
						"first_name": "Fictional " + label,
						"enabled": 1,
						"send_welcome_email": 0,
						"roles": [{"role": role}],
					}
				).insert()
				cls.users[label] = name
		cls.shop = None
		if frappe.db.has_column("WhatsApp Account", "doco_shop"):
			cls.shop = (
				frappe.get_doc({"doctype": "Social Shop", "shop_name": cls.prefix, "enabled": 1})
				.insert()
				.name
			)
			for label in ("one", "two", "manager"):
				frappe.get_doc(
					{
						"doctype": "User Permission",
						"user": cls.users[label],
						"allow": "Social Shop",
						"for_value": cls.shop,
					}
				).insert()

	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		self.point = "conversation_" + uuid4().hex
		frappe.db.savepoint(self.point)
		self.enterContext(
			patch("requests.sessions.Session.request", side_effect=AssertionError("No external requests"))
		)
		self.enterContext(patch("frappe.sendmail", side_effect=AssertionError("No mail")))
		self.enterContext(patch("frappe.enqueue", side_effect=AssertionError("No worker dispatch")))
		self.realtime = self.enterContext(patch("frappe.publish_realtime"))
		self.account_id = "98" + str(int(uuid4().hex[:12], 16))
		self.peer = "5215550100999"
		self.account = frappe.get_doc(
			{
				"doctype": "WhatsApp Account",
				"account_name": self.prefix + uuid4().hex[:8],
				"phone_id": self.account_id,
				"status": "Active",
				"mode": "Demo",
				"doco_shop": self.shop,
				"is_default_incoming": 0,
				"is_default_outgoing": 0,
			}
		).insert()
		self.doc = api_conversations.get_or_create("WhatsApp", self.account_id, self.peer)
		frappe.set_user(self.users["one"])

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.flags.meta_webhook_receipt = None
		frappe.flags.meta_webhook_replay = False
		frappe.db.rollback(save_point=self.point)
		super().tearDown()

	def command(self, action="take", generation=1, command=None, **kwargs):
		return api_conversations.apply_control(
			self.doc.name, action, generation, command or uuid4().hex, **kwargs
		)

	def seed_bot(self):
		# Only the fixture sets Bot directly; no public activation API exists yet.
		frappe.db.set_value(
			api_conversations.DOCTYPE,
			self.doc.name,
			{"control_state": "Bot", "bot_enabled": 1, "human_owner": None},
		)

	def receipt(self, event_type="smb_message_echoes", account_id=None):
		from frappe_whatsapp.webhook_receipts import record_events

		return record_events(
			[
				{
					"provider": "WhatsApp",
					"account_id": account_id or self.account_id,
					"app_id": "9800001",
					"event_type": event_type,
					"event_id": uuid4().hex,
					"payload": {},
				}
			]
		)[0]

	@contextmanager
	def receipt_context(self, name, replay=False):
		before = frappe.flags.get("meta_webhook_receipt"), frappe.flags.get("meta_webhook_replay")
		frappe.flags.meta_webhook_receipt, frappe.flags.meta_webhook_replay = name, replay
		try:
			yield
		finally:
			frappe.flags.meta_webhook_receipt, frappe.flags.meta_webhook_replay = before

	def observation(self, action="external_outbound", historical=False):
		return api_conversations.internal_apply_provider_event(
			"WhatsApp", self.account_id, self.peer, action, historical=historical
		)

	def test_identity_and_safe_defaults(self):
		self.assertEqual(
			self.doc.name, api_conversations.conversation_key("WhatsApp", self.account_id, self.peer)
		)
		self.assertNotEqual(
			self.doc.name, api_conversations.conversation_key("WhatsApp", self.account_id + "1", self.peer)
		)
		self.assertNotEqual(
			self.doc.name, api_conversations.conversation_key("Messenger", self.account_id, self.peer)
		)
		self.assertEqual((self.doc.control_state, self.doc.generation, self.doc.bot_enabled), ("Human", 1, 0))
		self.assertFalse(self.doc.human_owner)
		for invalid in (None, 123, " 123", "+123", "None", "１２３"):
			with self.subTest(invalid=invalid), self.assertRaises(frappe.ValidationError):
				api_conversations.conversation_key("WhatsApp", self.account_id, invalid)
		self.assertEqual(
			self.doc.name, api_conversations.get_or_create("WhatsApp", self.account_id, self.peer).name
		)

	def test_take_conflict_and_stable_command_replay_after_transfer(self):
		command = uuid4().hex
		first = self.command(command=command)
		self.assertEqual((first["generation"], first["human_owner"]), (2, self.users["one"]))
		frappe.set_user(self.users["two"])
		with self.assertRaises(frappe.TimestampMismatchError):
			self.command()
		frappe.set_user(self.users["one"])
		transferred = self.command("transfer", 2, owner=self.users["two"])
		self.assertEqual(transferred["generation"], 3)
		replay = self.command(command=command)
		self.assertTrue(replay["replayed"])
		self.assertEqual(replay["generation"], 2)
		self.assertEqual(api_conversations.get_conversation(self.doc.name)["generation"], 3)
		self.assertEqual(frappe.db.count(api_conversations.EVENT, {"conversation": self.doc.name}), 2)
		with self.assertRaises(frappe.ValidationError):
			self.command(command=command, reason="changed input")

	def test_owner_transfer_manager_reason_and_release_never_bot(self):
		self.command()
		frappe.set_user(self.users["two"])
		with self.assertRaises(frappe.PermissionError):
			self.command(generation=2)
		frappe.set_user(self.users["manager"])
		with self.assertRaises(frappe.PermissionError):
			self.command(generation=2)
		taken = self.command(generation=2, reason="Fictional manager transfer")
		self.assertEqual(taken["generation"], 3)
		released = self.command("release", 3)
		self.assertEqual(
			(released["control_state"], released["bot_enabled"], released["generation"]), ("Human", 0, 4)
		)
		self.assertFalse(released["human_owner"])

	def test_request_is_audit_only_and_does_not_take_authority(self):
		self.command()
		frappe.set_user(self.users["two"])
		requested = self.command("request", 2)
		self.assertEqual((requested["generation"], requested["human_owner"]), (2, self.users["one"]))
		with api_conversations.conversation_fence(self.doc.name), self.assertRaises(frappe.PermissionError):
			api_conversations.assert_current_generation(self.doc.name, 2)

	def test_close_reopen_and_no_public_bot_activation(self):
		self.command()
		closed = self.command("close", 2)
		self.assertEqual(closed["control_state"], "Closed")
		with self.assertRaises(frappe.TimestampMismatchError):
			self.command(generation=3)
		reopened = self.command("reopen", 3)
		self.assertEqual(
			(reopened["control_state"], reopened["bot_enabled"], reopened["generation"]), ("Human", 0, 4)
		)
		self.assertFalse(reopened["human_owner"])
		with self.assertRaises(frappe.ValidationError):
			self.command("start_bot", 4)

	def test_generic_models_and_forged_json_capability_are_private(self):
		changed = frappe.get_doc(api_conversations.DOCTYPE, self.doc.name)
		changed.control_state = "Bot"
		changed.flags.crm_conversation_service = {"trusted": True}
		with self.assertRaises(frappe.PermissionError):
			changed.save(ignore_permissions=True)
		with self.assertRaises(frappe.PermissionError):
			frappe.get_list(api_conversations.DOCTYPE)
		self.command()
		event_name = frappe.db.get_value(api_conversations.EVENT, {"conversation": self.doc.name}, "name")
		event = frappe.get_doc(api_conversations.EVENT, event_name)
		event.reason = "forged"
		with self.assertRaises(frappe.PermissionError):
			event.save(ignore_permissions=True)
		with self.assertRaises(frappe.PermissionError):
			frappe.delete_doc(api_conversations.EVENT, event_name, ignore_permissions=True)
		self.assertNotIn(api_conversations.get_or_create, frappe.whitelisted)
		self.assertNotIn(api_conversations.internal_apply_provider_event, frappe.whitelisted)
		self.assertNotIn(api_conversations.assert_current_generation, frappe.whitelisted)

	def test_dispatch_requires_fence_current_owner_and_active_account(self):
		self.command()
		with self.assertRaises(frappe.PermissionError):
			api_conversations.assert_current_generation(self.doc.name, 2)
		with api_conversations.conversation_fence(self.doc.name):
			with api_conversations.conversation_fence(self.doc.name):
				self.assertEqual(
					api_conversations.assert_current_generation(self.doc.name, 2).name, self.doc.name
				)
			self.assertEqual(
				api_conversations.assert_current_generation(self.doc.name, 2).name, self.doc.name
			)
			with self.assertRaises(frappe.TimestampMismatchError):
				api_conversations.assert_current_generation(self.doc.name, 1)
			with self.assertRaises(frappe.PermissionError):
				api_conversations.assert_current_generation(self.doc.name, 2, origin="Bot")
			frappe.db.set_value("WhatsApp Account", self.account.name, "status", "Inactive")
			with self.assertRaises(frappe.PermissionError):
				api_conversations.assert_current_generation(self.doc.name, 2)

	def test_reference_permission_not_inherited_from_account(self):
		from crm.api.inquiries import create_inquiry

		inquiry = create_inquiry(
			{
				"title": "Fictional scoped conversation",
				"source_type": "Manual",
				"client_request_id": uuid4().hex,
			}
		)
		linked = api_conversations.get_or_create(
			"WhatsApp",
			self.account_id,
			self.peer + "1",
			reference_doctype="CRM Inquiry",
			reference_name=inquiry["name"],
		)
		self.assertEqual(api_conversations.get_conversation(linked.name)["reference_name"], inquiry["name"])
		frappe.set_user(self.users["two"])
		with self.assertRaises(frappe.PermissionError):
			api_conversations.get_conversation(linked.name)
		with self.assertRaises(frappe.PermissionError):
			api_conversations.apply_control(linked.name, "take", 1, uuid4().hex)

	def test_current_shop_scope_and_target_owner(self):
		if not self.shop:
			self.skipTest("Optional shop dimension absent; bare CRM covered separately")
		frappe.set_user(self.users["outsider"])
		with self.assertRaises(frappe.PermissionError):
			api_conversations.get_conversation(self.doc.name)
		frappe.set_user(self.users["one"])
		self.command()
		with self.assertRaises(frappe.PermissionError):
			self.command("transfer", 2, owner=self.users["outsider"])
		frappe.db.delete(
			"User Permission", {"user": self.users["one"], "allow": "Social Shop", "for_value": self.shop}
		)
		with self.assertRaises(frappe.PermissionError):
			api_conversations.get_conversation(self.doc.name)
		with self.assertRaises(frappe.PermissionError):
			self.command(generation=2)

	def test_no_nested_transaction_boundary_or_sensitive_realtime(self):
		with (
			patch.object(frappe.db, "commit", side_effect=AssertionError("nested commit")),
			patch.object(frappe.db, "rollback", side_effect=AssertionError("nested rollback")),
		):
			self.command()
		args, kwargs = self.realtime.call_args
		self.assertEqual(set(args[1]), {"name", "generation"})
		self.assertEqual(kwargs["user"], self.users["one"])
		self.assertTrue(kwargs["after_commit"])
		projected = api_conversations.get_conversation(self.doc.name)
		for forbidden in ("token", "app_secret", "notes", "transcript", "payload"):
			self.assertNotIn(forbidden, projected)

	def test_external_echo_is_deduplicated_and_normal_retry_still_holds(self):
		self.seed_bot()
		receipt = self.receipt()
		with self.receipt_context(receipt, replay=True):
			first = self.observation()
			again = self.observation()
		self.assertEqual((first["control_state"], first["generation"], first["bot_enabled"]), ("Human", 2, 0))
		self.assertTrue(again["replayed"])
		self.assertEqual(frappe.db.count(api_conversations.EVENT, {"conversation": self.doc.name}), 1)

	def test_provider_first_attempt_rollback_then_retry_applies_hold(self):
		self.seed_bot()
		receipt = self.receipt()
		point = "provider_attempt_" + uuid4().hex
		frappe.db.savepoint(point)
		with self.receipt_context(receipt):
			self.observation()
		frappe.db.rollback(save_point=point)
		self.assertEqual(
			frappe.db.get_value(api_conversations.DOCTYPE, self.doc.name, "control_state"), "Bot"
		)
		with self.receipt_context(receipt, replay=True):
			retried = self.observation()
		self.assertFalse(retried["replayed"])
		self.assertEqual((retried["control_state"], retried["generation"]), ("Human", 2))

	def test_history_and_correlated_echo_never_change_authority(self):
		self.seed_bot()
		for kind, action, explicit in (
			("history", "external_outbound", False),
			("smb_message_echoes", "external_outbound", True),
			("smb_message_echoes", "own_outbound", False),
		):
			with self.subTest(kind=kind, action=action), self.receipt_context(self.receipt(kind)):
				result = self.observation(action, historical=explicit)
				self.assertEqual((result["control_state"], result["generation"]), ("Bot", 1))

	def test_provider_loss_and_return_never_resume_bot(self):
		self.seed_bot()
		with self.receipt_context(self.receipt()):
			lost = self.observation("control_lost")
		with self.receipt_context(self.receipt()):
			returned = self.observation("control_returned")
		self.assertEqual((lost["control_state"], lost["provider_control"]), ("Paused", "Other"))
		self.assertEqual(
			(returned["control_state"], returned["provider_control"], returned["bot_enabled"]),
			("Paused", "Ours", 0),
		)
		self.assertGreater(returned["generation"], lost["generation"])

	def test_external_echo_cannot_reopen_closed_conversation(self):
		self.command()
		self.command("close", 2)
		with self.receipt_context(self.receipt()):
			result = self.observation()
		self.assertEqual((result["control_state"], result["bot_enabled"]), ("Closed", 0))

	def test_provider_observation_rejects_untrusted_and_foreign_account(self):
		with self.assertRaises(frappe.PermissionError):
			self.observation()
		with self.receipt_context(self.receipt(account_id=self.account_id + "1")):
			with self.assertRaises(frappe.PermissionError):
				self.observation()
		self.assertEqual(frappe.db.count(api_conversations.EVENT, {"conversation": self.doc.name}), 0)

	def test_current_role_and_enabled_user_revocation(self):
		# Cache population cannot preserve a revoked role in a later command.
		frappe.get_roles(self.users["one"])
		self.command()
		frappe.db.delete(
			"Has Role", {"parent": self.users["one"], "parenttype": "User", "role": "Sales User"}
		)
		with self.assertRaises(frappe.PermissionError):
			self.command(generation=2)
		frappe.set_user(self.users["two"])
		frappe.db.set_value("User", self.users["two"], "enabled", 0)
		with self.assertRaises(frappe.PermissionError):
			api_conversations.get_conversation(self.doc.name)

	def test_account_rebinding_and_shop_movement_cannot_redirect(self):
		if self.shop:
			frappe.db.set_value("WhatsApp Account", self.account.name, "doco_shop", None)
			with self.assertRaises(frappe.PermissionError):
				api_conversations.get_conversation(self.doc.name)
			frappe.db.set_value("WhatsApp Account", self.account.name, "doco_shop", self.shop)
		frappe.db.set_value("WhatsApp Account", self.account.name, "phone_id", self.account_id + "1")
		frappe.set_user("Administrator")
		frappe.get_doc(
			{
				"doctype": "WhatsApp Account",
				"account_name": self.prefix + uuid4().hex[:8],
				"phone_id": self.account_id,
				"status": "Active",
				"mode": "Demo",
				"doco_shop": self.shop,
			}
		).insert()
		for action in (
			lambda: api_conversations.get_conversation(self.doc.name),
			lambda: api_conversations.get_or_create("WhatsApp", self.account_id, self.peer),
		):
			with self.assertRaises(frappe.PermissionError):
				action()

	def test_broker_list_never_exposes_another_reference(self):
		from crm.api.inquiries import create_inquiry

		inquiry = create_inquiry(
			{"title": "Fictional private inquiry", "source_type": "Manual", "client_request_id": uuid4().hex}
		)
		linked = api_conversations.get_or_create(
			"WhatsApp",
			self.account_id,
			self.peer + "2",
			reference_doctype="CRM Inquiry",
			reference_name=inquiry["name"],
		)
		frappe.set_user(self.users["two"])
		rows = api_conversations.list_conversations("WhatsApp", self.account_id)
		self.assertEqual([row["name"] for row in rows], [self.doc.name])
		self.assertNotIn(linked.name, str(rows))
		frappe.set_user("Guest")
		with self.assertRaises(frappe.PermissionError):
			api_conversations.list_conversations("WhatsApp", self.account_id)

	def test_messenger_send_roles_stay_narrow(self):
		if "doco_marketing" not in frappe.get_installed_apps():
			self.skipTest("Optional Messenger adapter absent")
		frappe.set_user("Administrator")
		page_id = self.account_id + "2"
		frappe.get_doc(
			{
				"doctype": "Messenger Page",
				"page_name": self.prefix,
				"page_id": page_id,
				"enabled": 1,
				"shop": self.shop,
			}
		).insert()
		doc = api_conversations.get_or_create("Messenger", page_id, self.peer)
		frappe.set_user(self.users["manager"])
		with self.assertRaises(frappe.PermissionError):
			api_conversations.apply_control(doc.name, "take", 1, uuid4().hex)
		frappe.set_user(self.users["one"])
		result = api_conversations.apply_control(doc.name, "take", 1, uuid4().hex)
		self.assertEqual(result["generation"], 2)
		with api_conversations.conversation_fence(doc.name), self.assertRaises(frappe.PermissionError):
			api_conversations.assert_current_generation(doc.name, 2)  # Provider control is still Unknown.


def system_time(seconds):
	return convert_utc_to_system_timezone(
		datetime.fromtimestamp(seconds, timezone.utc).replace(tzinfo=None)
	).replace(tzinfo=None)


class TestConversationActivitySql(unittest.TestCase):
	def setUp(self):
		self.point = "customer_activity_" + uuid4().hex
		frappe.db.savepoint(self.point)
		self.addCleanup(frappe.db.rollback, save_point=self.point)
		self.addCleanup(frappe.set_user, frappe.session.user)
		frappe.set_user("Administrator")
		self.account_id = "96" + str(int(uuid4().hex[:12], 16))
		self.peer = "52" + str(int(uuid4().hex[:12], 16))
		self.now = int(time.time()) - 2
		self.account = frappe.get_doc(
			{
				"doctype": "WhatsApp Account",
				"account_name": "activity-" + uuid4().hex,
				"phone_id": self.account_id,
				"status": "Active",
				"mode": "Live",
				"app_id": "999101",
				"business_id": "999102",
				"version": "v23.0",
				"url": "https://graph.facebook.com",
				"token": "fictional-unused",
			}
		).insert(ignore_permissions=True)
		self.doc = control.get_or_create("WhatsApp", self.account_id, self.peer)
		self.seed("Bot")
		for target in (
			"frappe_whatsapp.transport.raw",
			"frappe_whatsapp.transport.api",
			"frappe.enqueue",
			"frappe.sendmail",
			"crm.api.whatsapp_routing.resolve_reference_for_number",
		):
			self.enterContext(
				patch(target, side_effect=AssertionError("customer activity invoked unrelated side effect"))
			)
		self.enterContext(patch.object(frappe, "request", None))
		self.enterContext(
			patch.object(control, "get_or_create", side_effect=AssertionError("activity created identity"))
		)

	def seed(self, state, *, boundary=None, generation=7, owner=None):
		frappe.db.set_value(
			control.DOCTYPE,
			self.doc.name,
			{
				"control_state": state,
				"bot_enabled": int(state == "Bot"),
				"human_owner": owner,
				"generation": generation,
				"modified": boundary or system_time(self.now - 60),
			},
			update_modified=False,
		)
		self.doc.reload()

	def receipt(self, *, timestamp=None, peer=None, event_type="message", kind="text", account=None):
		from frappe_whatsapp.webhook_receipts import record_events

		account = account or self.account
		message = {
			"from": peer or self.peer,
			"id": "wamid." + uuid4().hex,
			"timestamp": str(self.now if timestamp is None else timestamp),
			"type": kind,
			kind: {"body": "private raw reply"},
		}
		payload = {
			"business_id": account.business_id,
			"change": {
				"field": "messages",
				"value": {
					"messaging_product": "whatsapp",
					"metadata": {"phone_number_id": account.phone_id},
					"messages": [message],
				},
			},
		}
		name = record_events(
			[
				{
					"provider": "WhatsApp",
					"account_id": account.phone_id,
					"app_id": account.app_id,
					"event_type": event_type,
					"event_id": message["id"],
					"payload": payload,
				}
			]
		)[0]
		frappe.db.set_value(
			"Meta Webhook Receipt",
			name,
			{"state": "Processing", "attempts": 1, "lease_until": now_datetime() + timedelta(minutes=5)},
			update_modified=False,
		)
		return frappe.get_doc("Meta Webhook Receipt", name)

	@contextmanager
	def context(self, receipt, replay=False):
		before = frappe.flags.get("meta_webhook_receipt"), frappe.flags.get("meta_webhook_replay")
		frappe.flags.meta_webhook_receipt, frappe.flags.meta_webhook_replay = receipt.name, replay
		try:
			yield
		finally:
			frappe.flags.meta_webhook_receipt, frappe.flags.meta_webhook_replay = before

	def apply(self, receipt, timestamp=None, **kwargs):
		return activity.internal_apply_customer_activity(
			"WhatsApp",
			self.account_id,
			self.peer,
			receipt_name=receipt.name,
			provider_timestamp=self.now if timestamp is None else timestamp,
			**kwargs,
		)

	def test_guest_fresh_reply_holds_bot_and_invalidates_old_followup_generation(self):
		receipt = self.receipt()
		frappe.set_user("Guest")
		with self.context(receipt):
			result = self.apply(receipt)
		self.assertEqual(
			(result["control_state"], result["generation"], result["bot_enabled"]), ("Human", 8, 0)
		)
		self.assertEqual(result["reason_code"], "customer_reply_held_bot")
		self.assertFalse(result["human_owner"])
		with control.conversation_fence(self.doc.name), self.assertRaises(frappe.TimestampMismatchError):
			control.assert_current_generation(
				self.doc.name, 7, origin="Bot", actor_user="Guest", run_name="pending-followup"
			)
		event = frappe.db.get_value(
			control.EVENT,
			{"source_receipt": receipt.name},
			["action", "origin", "actor_user", "result_json"],
			as_dict=True,
		)
		self.assertEqual((event.action, event.origin), ("customer_reply", "Provider"))
		self.assertFalse(event.actor_user)
		self.assertNotIn("private raw reply", event.result_json)

	def test_replayed_reply_cannot_revoke_a_newer_bot_grant(self):
		receipt = self.receipt()
		with self.context(receipt):
			self.apply(receipt)
		self.seed("Bot", generation=9, boundary=system_time(self.now + 1))
		with self.context(receipt, replay=True):
			replay = self.apply(receipt)
		self.assertTrue(replay["replayed"])
		self.doc.reload()
		self.assertEqual((self.doc.control_state, self.doc.generation), ("Bot", 9))
		self.assertEqual(frappe.db.count(control.EVENT, {"source_receipt": receipt.name}), 1)

	def test_retry_flag_does_not_skip_first_valid_hold(self):
		receipt = self.receipt()
		with self.context(receipt, replay=True):
			self.assertEqual(self.apply(receipt)["reason_code"], "customer_reply_held_bot")

	def test_delayed_reply_newer_than_grant_has_no_arbitrary_age_cutoff(self):
		self.seed("Bot", boundary=system_time(self.now - 7200))
		receipt = self.receipt(timestamp=self.now - 3600)
		with self.context(receipt):
			self.assertEqual(self.apply(receipt, self.now - 3600)["reason_code"], "customer_reply_held_bot")

	def test_old_same_second_and_microsecond_boundary_do_not_revoke_control(self):
		for boundary in (
			system_time(self.now + 1),
			system_time(self.now),
			system_time(self.now) + timedelta(microseconds=1),
		):
			self.seed("Bot", boundary=boundary)
			receipt = self.receipt()
			with self.context(receipt):
				self.assertEqual(self.apply(receipt)["reason_code"], "customer_activity_precedes_control")
			self.doc.reload()
			self.assertEqual(
				(self.doc.control_state, self.doc.generation, self.doc.bot_enabled), ("Bot", 7, 1)
			)

	def test_future_message_and_its_later_replay_never_become_a_new_command(self):
		timestamp = self.now + 3600
		receipt = self.receipt(timestamp=timestamp)
		with self.context(receipt):
			self.assertEqual(self.apply(receipt, timestamp)["reason_code"], "customer_activity_future")
			frappe.db.set_value(
				"Meta Webhook Receipt",
				receipt.name,
				{"attempts": 2, "lease_until": system_time(timestamp + 300)},
				update_modified=False,
			)
			with patch.object(activity, "now_datetime", return_value=system_time(timestamp + 1)):
				result = self.apply(receipt, timestamp)
		self.assertTrue(result["replayed"])
		self.doc.reload()
		self.assertEqual(self.doc.control_state, "Bot")

	def test_receipt_arrival_time_is_not_activity_time(self):
		receipt = self.receipt(timestamp=self.now - 120)
		frappe.db.set_value(
			"Meta Webhook Receipt",
			receipt.name,
			"received_at",
			now_datetime() + timedelta(days=1),
			update_modified=False,
		)
		with self.context(receipt):
			self.assertEqual(
				self.apply(receipt, self.now - 120)["reason_code"], "customer_activity_precedes_control"
			)

	def test_human_owner_paused_and_closed_are_preserved(self):
		for state in ("Human", "Paused", "Closed"):
			self.seed(state, owner="Administrator")
			receipt = self.receipt()
			with self.context(receipt):
				result = self.apply(receipt)
			self.assertEqual(
				(result["control_state"], result["human_owner"], result["generation"], result["bot_enabled"]),
				(state, "Administrator", 7, 0),
			)

	def test_fresh_or_stale_reply_never_materializes_missing_conversation(self):
		other = self.peer + "1"
		for timestamp in (self.now, self.now - 86400):
			receipt = self.receipt(peer=other, timestamp=timestamp)
			with self.context(receipt):
				result = activity.internal_apply_customer_activity(
					"WhatsApp",
					self.account_id,
					other,
					receipt_name=receipt.name,
					provider_timestamp=timestamp,
				)
			self.assertEqual(result["reason_code"], "customer_activity_no_conversation")
			self.assertFalse(
				frappe.db.exists(
					control.DOCTYPE, control.conversation_key("WhatsApp", self.account_id, other)
				)
			)

	def test_history_and_noncustomer_system_messages_cannot_hold_or_create(self):
		for kind in ("history", "smb_app_state_sync"):
			receipt = self.receipt(event_type=kind)
			with self.context(receipt), self.assertRaises(activity.CustomerActivityError):
				self.apply(receipt)
		receipt = self.receipt(kind="system")
		with self.context(receipt):
			self.assertEqual(self.apply(receipt)["reason_code"], "customer_activity_type_unsupported")
		self.doc.reload()
		self.assertEqual(self.doc.control_state, "Bot")

	def test_actual_private_assistant_principal_is_excluded(self):
		if not frappe.db.exists("DocType", "Asistente Canal"):
			self.skipTest("Eight-app fixture includes the Doco private principal schema")
		private = frappe.get_doc(
			{
				"doctype": "Asistente Canal",
				"name": "activity-private-" + uuid4().hex,
				"channel": "WhatsApp",
				"external_id": self.peer,
				"role": "Staff",
				"enabled": 0,
				"owner": "Administrator",
				"modified_by": "Administrator",
				"creation": now_datetime(),
				"modified": now_datetime(),
				"docstatus": 0,
				"idx": 0,
			}
		)
		private.db_insert()  # Explicit isolated fixture; no principal provisioning hooks.
		receipt = self.receipt()
		with self.context(receipt):
			self.assertEqual(self.apply(receipt)["reason_code"], "customer_activity_unavailable")
		self.doc.reload()
		self.assertEqual((self.doc.control_state, self.doc.generation), ("Bot", 7))
		self.assertEqual(frappe.db.count(control.EVENT, {"source_receipt": receipt.name}), 0)

	def test_forged_context_claimed_timestamp_and_peer_are_denied(self):
		receipt = self.receipt()
		with self.assertRaises(activity.CustomerActivityError):
			self.apply(receipt)
		with self.context(receipt):
			for timestamp in (self.now + 1, True, str(self.now)):
				with self.assertRaises(activity.CustomerActivityError):
					self.apply(receipt, timestamp)
			with self.assertRaises(activity.CustomerActivityError):
				activity.internal_apply_customer_activity(
					"WhatsApp",
					self.account_id,
					self.peer + "1",
					receipt_name=receipt.name,
					provider_timestamp=self.now,
				)
			with patch.object(frappe, "request", object()), self.assertRaises(activity.CustomerActivityError):
				self.apply(receipt)

	def test_nonprocessing_and_tampered_actual_receipts_are_denied(self):
		for field, value in (("state", "Processed"), ("payload_hash", "0" * 64), ("event_key", "0" * 64)):
			receipt = self.receipt()
			frappe.db.set_value("Meta Webhook Receipt", receipt.name, field, value, update_modified=False)
			with self.context(receipt), self.assertRaises(activity.CustomerActivityError):
				self.apply(receipt)

	def test_processing_flag_without_live_claim_cannot_mutate_control(self):
		for values in (
			{"attempts": 0},
			{"lease_until": None},
			{"lease_until": now_datetime() - timedelta(seconds=1)},
		):
			receipt = self.receipt()
			frappe.db.set_value("Meta Webhook Receipt", receipt.name, values, update_modified=False)
			with (
				self.context(receipt),
				self.assertRaisesRegex(activity.CustomerActivityError, "customer_activity_claim_required"),
			):
				self.apply(receipt)
		self.doc.reload()
		self.assertEqual((self.doc.control_state, self.doc.generation), ("Bot", 7))

	def test_current_revoked_demo_app_and_business_scope_are_denied(self):
		receipt = self.receipt()
		for field, value in (
			("status", "Inactive"),
			("mode", "Demo"),
			("app_id", "different"),
			("business_id", "different"),
		):
			original = self.account.get(field)
			frappe.db.set_value("WhatsApp Account", self.account.name, field, value, update_modified=False)
			with (
				self.context(receipt),
				self.assertRaisesRegex(
					activity.CustomerActivityError, "customer_activity_account_unavailable"
				),
			):
				self.apply(receipt)
			frappe.db.set_value("WhatsApp Account", self.account.name, field, original, update_modified=False)

	def test_account_record_reassignment_cannot_hold_wrong_conversation(self):
		frappe.db.set_value(
			control.DOCTYPE, self.doc.name, "account_record", "other-account", update_modified=False
		)
		receipt = self.receipt()
		with (
			self.context(receipt),
			self.assertRaisesRegex(activity.CustomerActivityError, "customer_activity_account_unavailable"),
		):
			self.apply(receipt)

	def test_hold_and_audit_share_outer_rollback_and_prior_request_work_survives(self):
		receipt = self.receipt()
		frappe.db.set_value("WhatsApp Account", self.account.name, "version", "v24.0", update_modified=False)
		point = "activity_outer_" + uuid4().hex
		frappe.db.savepoint(point)
		original = control._persist_transition

		def fail_after_projection(*args, **kwargs):
			original(*args, **kwargs)
			raise RuntimeError("fictional later projection failure")

		with (
			self.context(receipt),
			patch.object(control, "_persist_transition", side_effect=fail_after_projection),
		):
			with self.assertRaises(RuntimeError):
				self.apply(receipt)
		self.assertEqual(frappe.db.get_value("WhatsApp Account", self.account.name, "version"), "v24.0")
		self.assertEqual(frappe.db.get_value(control.DOCTYPE, self.doc.name, "control_state"), "Human")
		frappe.db.rollback(save_point=point)  # Only the outer receipt owner rolls back.
		self.doc.reload()
		self.assertEqual((self.doc.control_state, self.doc.generation), ("Bot", 7))
		self.assertEqual(frappe.db.count(control.EVENT, {"source_receipt": receipt.name}), 0)
		self.assertEqual(frappe.db.get_value("WhatsApp Account", self.account.name, "version"), "v24.0")


# Our frappe_whatsapp fork routes ALL Graph traffic through its `transport`
# Message sends now use the bounded message HTTP adapter after the scope guard.
# Keep that guard active and double only the provider call.
_MPR = "frappe_whatsapp.transport._message_api"


class StoredConversationFixture(WhatsAppReadFixture):
	def stored_message(self, frm=None, **over):
		from frappe.utils.password import set_encrypted_password

		frappe.set_user("Administrator")
		account = self.accounts["a"].name
		set_encrypted_password("WhatsApp Account", account, "fictional-unused", "token")
		doc = frappe.get_doc(
			{
				"doctype": "WhatsApp Message",
				"type": "Incoming",
				"from": frm or self.peer,
				"to": self.peer,
				"whatsapp_account": account,
				"content_type": "text",
				"message_type": "Manual",
				"message_id": "wamid.enrichment." + uuid4().hex,
				"message": "Fictional message",
				**over,
			}
		).insert()
		self.assertTrue(doc.is_demo)
		frappe.set_user(self.actor_a)
		return doc

	def row(self, frm=None, **over):
		doc = self.stored_message(frm, **over)
		return frappe.db.get_value("WhatsApp Message", doc.name, _wa_message_fields(), as_dict=True)


def _open_status() -> str:
	name = frappe.db.get_value(
		"CRM Deal Status", {"type": "Open", "hidden": 0}, "name"
	) or frappe.db.get_value("CRM Deal Status", {"type": "Ongoing", "hidden": 0}, "name")
	assert name, "site has no non-terminal CRM Deal Status"
	return name


class TestEnrich(StoredConversationFixture, IntegrationTestCase):
	def test_orphan_message_falls_back_from_name_to_sender_number(self):
		"""A reference-less orphan row must not crash and must name itself from the sender number (there's no reference doc to name from)."""
		row = self.row(frm="5215559990123", message="hola", reference_doctype=None, reference_name=None)
		out = enrich_whatsapp_messages([row])
		self.assertEqual(len(out), 1)
		self.assertEqual(out[0]["from_name"], "5215559990123")

	def test_deleted_reference_does_not_crash(self):
		"""A dangling legacy parent is excluded without revealing its sender."""
		row = self.row(
			frm="5215559990124",
			reference_doctype="CRM Deal",
			reference_name=self.deal.name,
		)
		# Simulate a retained historical row whose parent no longer exists.
		frappe.db.set_value("WhatsApp Message", row.name, "reference_name", "CRM-DEAL-DOES-NOT-EXIST")
		out = enrich_whatsapp_messages([row])
		self.assertEqual(out, [])
		self.assertEqual(get_from_name(row), "")

	def test_get_from_name_direct_orphan(self):
		row = self.row(frm="5215559990125", reference_doctype=None, reference_name=None)
		self.assertEqual(get_from_name(row), "5215559990125")
		# Presentation data alone cannot supply a persisted account identity.
		self.assertEqual(get_from_name({"from": "521999", "reference_doctype": None}), "")

	def test_template_message_resolves_body_header_footer_with_params(self):
		tpl_name = "test_enrich_tpl-es"
		if not frappe.db.exists("WhatsApp Templates", tpl_name):
			tpl = frappe.new_doc("WhatsApp Templates")
			tpl.name = tpl_name
			tpl.update(
				{
					"template_name": "test_enrich_tpl",
					"actual_name": "test_enrich_tpl",
					"template": "Hola {{1}}, tu folio {{2}}",
					"header": "Aviso {{1}}",
					"footer": "Gracias por tu compra",
					"language_code": "es",
					"status": "APPROVED",
				}
			)
			tpl.db_insert()  # bypass validate/after_insert -> no Meta POST

		row = self.row(
			message_type="Template",
			template=tpl_name,
			use_template=1,
			content_type="text",
			message=None,  # unresolved Template rows arrive body-less
			template_parameters=json.dumps(["Juan", "F-42"]),
			template_header_parameters=json.dumps(["URGENTE"]),
		)
		out = enrich_whatsapp_messages([row])
		self.assertEqual(out[0]["template"], "Hola Juan, tu folio F-42")
		self.assertEqual(out[0]["header"], "Aviso URGENTE")
		self.assertEqual(out[0]["footer"], "Gracias por tu compra")
		self.assertEqual(out[0]["template_name"], "test_enrich_tpl")

	def test_reply_message_resolves_reply_message(self):
		original = self.row(
			type="Incoming",
			frm="5215551230777",
			message="Mensaje original",
			message_id="wamid.origreply",
		)
		reply = self.row(
			type="Outgoing",
			to=original["from"],
			message="Es una respuesta",
			is_reply=1,
			reply_to_message_id="wamid.origreply",
		)
		out = enrich_whatsapp_messages([original, reply])
		reply_out = next(m for m in out if m["name"] == reply["name"])
		self.assertEqual(reply_out["reply_message"], "Mensaje original")
		self.assertEqual(reply_out["reply_to"], original["name"])
		self.assertEqual(reply_out["reply_to_type"], "Incoming")
		# reply_to_from labels the REPLIED-TO sender — here the orphan original's
		# number.
		self.assertEqual(reply_out["reply_to_from"], "5215551230777")

	def test_corrupt_template_params_keep_thread_alive(self):
		"""Audit M6: a Template row with corrupt stored JSON params must not 500 the whole thread (deal + orphan views share this enricher) — the raw template body is kept and the other bubbles still render."""
		tpl_name = "test_enrich_tpl-es"
		if not frappe.db.exists("WhatsApp Templates", tpl_name):
			tpl = frappe.new_doc("WhatsApp Templates")
			tpl.name = tpl_name
			tpl.update(
				{
					"template_name": "test_enrich_tpl",
					"actual_name": "test_enrich_tpl",
					"template": "Hola {{1}}, tu folio {{2}}",
					"header": "Aviso {{1}}",
					"footer": "Gracias por tu compra",
					"language_code": "es",
					"status": "APPROVED",
				}
			)
			tpl.db_insert()

		normal = self.row(frm="5215551230999", message="mensaje normal")
		corrupt = self.row(
			message_type="Template",
			template=tpl_name,
			use_template=1,
			message=None,
			template_parameters="{not valid json",  # corrupt
			template_header_parameters="[oops",  # corrupt
		)
		out = enrich_whatsapp_messages([normal, corrupt])  # must NOT raise
		self.assertEqual(len(out), 2)
		tpl_out = next(m for m in out if m["message_type"] == "Template")
		# substitution skipped, raw template body kept (not a blank bubble / 500)
		self.assertEqual(tpl_out["template"], "Hola {{1}}, tu folio {{2}}")
		self.assertEqual(tpl_out["header"], "Aviso {{1}}")

	def test_reaction_attaches_to_reacted_message_and_is_dropped(self):
		original = self.row(
			type="Incoming",
			frm="5215551230888",
			message="Foto lista",
			message_id="wamid.reactorig",
		)
		reaction = self.row(
			type="Incoming",
			frm="5215551230888",
			content_type="reaction",
			message="\U0001f44d",
			reply_to_message_id="wamid.reactorig",
		)
		out = enrich_whatsapp_messages([original, reaction])
		# reaction row is folded into its target and dropped from the list
		self.assertEqual([m["name"] for m in out], [original["name"]])
		self.assertEqual(out[0]["reaction"], "\U0001f44d")


class TestRealtimePayload(StoredConversationFixture, IntegrationTestCase):
	"""The native stored binding keeps the legacy payload in explicit user rooms."""

	def _wa_event(self, direction, frm, to):
		doc = self.stored_message(
			frm,
			type=direction,
			to=to,
			reference_doctype="CRM Deal",
			reference_name=self.deal.name,
		)
		frappe.db.after_commit = CallbackManager()
		self.realtime.reset_mock()
		on_update(doc, None)
		self.assertFalse(
			any(
				call.args and call.args[0] in {"whatsapp_message", "crm_notification"}
				for call in self.realtime.call_args_list
			)
		)
		# Run the actual callback without committing this rollback fixture.
		frappe.db.after_commit.run()
		calls = [call for call in self.realtime.call_args_list if call.args[0] == "whatsapp_message"]
		self.assertTrue(calls)
		self.assertNotIn(self.actor_b, [call.kwargs["user"] for call in calls])
		for call in calls:
			self.assertEqual(call.kwargs["room"], "user:" + call.kwargs["user"])
			self.assertNotIn("doctype", call.kwargs)
			if call.kwargs["user"] == self.actor_a:
				return call.args[1], call.kwargs
		self.fail("no authorized recipient event published")

	def test_incoming_payload_phone_is_from(self):
		payload, _ = self._wa_event("Incoming", "5215551111111", "5215552222222")
		self.assertEqual(payload["reference_doctype"], "CRM Deal")
		self.assertEqual(payload["reference_name"], self.deal.name)
		self.assertEqual(payload["phone"], "5215551111111")

	def test_outgoing_payload_phone_is_to(self):
		payload, _ = self._wa_event("Outgoing", "5215551111111", "5215552222222")
		self.assertEqual(payload["phone"], "5215552222222")


class TestSendPath(unittest.TestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		# A new WhatsApp Message defaults type=Outgoing (Frappe picks the first
		# Select option), so the composer send dispatches via the default OUTGOING
		# account with Meta mocked; ensure one exists.
		_ensure_account("Conv Send Acct", phone_id="9800011001", incoming=True, outgoing=True)

	def tearDown(self):
		frappe.db.rollback()

	def _deal(self, name=None):
		deal = frappe.get_doc({"doctype": "CRM Deal", "status": _open_status()})
		deal.flags.ignore_permissions = True
		return deal.insert(set_name=name)

	def test_create_whatsapp_message_persists_reference_and_provenance(self):
		"""The composer send stores the reference + recipient + Human provenance and dispatches through the (mocked) Meta layer, ending Success with a message_id."""
		deal = self._deal()
		with patch(_MPR, return_value={"messages": [{"id": "wamid.mock"}]}) as mock_send:
			name = create_whatsapp_message(
				reference_doctype="CRM Deal",
				reference_name=deal.name,
				message="Hola mundo",
				to="5215551110000",
				attach="",
				reply_to="",
				content_type="text",
			)
		mock_send.assert_called_once()  # the send path reached Meta (mocked), not silently skipped
		doc = frappe.get_doc("WhatsApp Message", name)
		self.assertEqual(doc.to, "5215551110000")
		self.assertEqual(doc.reference_doctype, "CRM Deal")
		self.assertEqual(doc.reference_name, deal.name)
		self.assertEqual(doc.message, "Hola mundo")
		self.assertEqual(doc.content_type, "text")
		self.assertEqual(doc.status, "Success")
		self.assertEqual(doc.message_id, "wamid.mock")
		if frappe.db.has_column("WhatsApp Message", "doco_sent_by_type"):
			self.assertEqual(doc.doco_sent_by_type, "Human")
			self.assertEqual(doc.doco_actor_user, "Administrator")

	def _send(self, deal, request_id="", message="Hola mundo"):
		return create_whatsapp_message(
			reference_doctype="CRM Deal",
			reference_name=deal.name,
			message=message,
			to="5215551110000",
			attach="",
			reply_to="",
			request_id=request_id,
		)

	def test_a_request_sent_again_goes_out_once(self):
		"""The phone's queue sends again what got no answer: the same request id answers the first message, and another one is another message."""
		deal, rid = self._deal(), uuid4().hex
		with patch(_MPR, return_value={"messages": [{"id": "wamid.mock"}]}) as meta:
			first = self._send(deal, rid)
			self.assertEqual(self._send(deal, rid), first)
			self.assertEqual(meta.call_count, 1)
			self.assertNotEqual(self._send(deal, uuid4().hex), first)
			self.assertNotEqual(self._send(deal), self._send(deal))
			self.assertEqual(meta.call_count, 4)

	def test_a_request_still_on_its_way_is_not_sent_beside_itself(self):
		deal, rid = self._deal(), uuid4().hex

		def meanwhile(*args, **kwargs):
			with self.assertRaises(frappe.TooManyRequestsError):
				self._send(deal, rid)
			return {"messages": [{"id": "wamid.mock"}]}

		with patch(_MPR, side_effect=meanwhile) as meta:
			self._send(deal, rid)
		self.assertEqual(meta.call_count, 1)

	def test_a_refused_request_may_be_sent_again(self):
		rid = uuid4().hex
		orig_flag = getattr(frappe.flags, "integration_request", None)
		frappe.flags.integration_request = frappe._dict(json=lambda: {"error": {"message": "network down"}})
		self.addCleanup(setattr, frappe.flags, "integration_request", orig_flag)
		deal = self._deal()
		reference = deal.name
		with patch(_MPR, side_effect=Exception("network down")), self.assertRaises(Exception):
			self._send(deal, rid)
		frappe.db.rollback()  # what the request does when it answers an error
		self.setUp()  # the account went with it
		deal = self._deal(reference)
		with patch(_MPR, return_value={"messages": [{"id": "wamid.mock"}]}) as meta:
			self.assertTrue(self._send(deal, rid))
		self.assertEqual(meta.call_count, 1)

	def test_what_whatsapp_took_is_not_sent_again_when_its_row_is_lost(self):
		"""WhatsApp is asked before the row is saved: a failure after that answers the repeat with a refusal, never with a second message."""
		rid, reference = uuid4().hex, self._deal().name
		with patch(_MPR, return_value={"messages": [{"id": "wamid.mock"}]}) as meta:
			with (
				patch.object(Document, "db_insert", side_effect=frappe.QueryDeadlockError("lost")),
				self.assertRaises(frappe.QueryDeadlockError),
			):
				self._send(frappe.get_doc("CRM Deal", reference), rid)
			frappe.db.rollback()  # what the request does when it answers an error
			self.setUp()  # the account went with it
			deal = self._deal(reference)
			for _again in range(2):
				with self.assertRaisesRegex(frappe.ValidationError, "could not be confirmed"):
					self._send(deal, rid)
			self.assertEqual(meta.call_count, 1)
			# a person who sends it again on purpose makes another request
			self.assertTrue(self._send(deal, uuid4().hex))

	def test_outgoing_http_failure_surfaces_not_silent(self):
		"""A failed Meta send must raise (status Failed + throw), never be swallowed into a silent 'Sent' — the frappe_whatsapp send contract create_whatsapp_message relies on."""
		acct = _ensure_account("Conv Send Fail Acct", phone_id="9800011002")
		msg = frappe.new_doc("WhatsApp Message")
		msg.update(
			{
				"type": "Outgoing",
				"to": "5215551110000",
				"message": "boom",
				"content_type": "text",
				"whatsapp_account": acct,
			}
		)

		class _FakeResp:
			def json(self):
				return {"error": {"message": "network down"}}

		orig_flag = getattr(frappe.flags, "integration_request", None)
		frappe.flags.integration_request = _FakeResp()
		try:
			with patch(_MPR, side_effect=Exception("network down")):
				with self.assertRaises(Exception):
					msg.insert(ignore_permissions=True)
		finally:
			frappe.flags.integration_request = orig_flag


class TestValidateResolverIntegration(unittest.TestCase):
	"""Unreferenced inbound text auto-attaches to the contact's open deal."""

	_PHONE = "+5215559990042"

	def setUp(self):
		frappe.set_user("Administrator")
		self.acct = _ensure_account("Conv Resolver Acct", phone_id="conv_resolver_pid", incoming=True)
		self.contact = frappe.get_doc(
			{
				"doctype": "Contact",
				"first_name": "Conversation Resolver Test",
				"phone_nos": [{"phone": self._PHONE, "is_primary_mobile_no": 1}],
			}
		)
		self.contact.flags.ignore_permissions = True
		self.contact.insert()
		self.deal = frappe.get_doc(
			{
				"doctype": "CRM Deal",
				"status": _open_status(),
				"contacts": [{"contact": self.contact.name, "is_primary": 1}],
			}
		)
		self.deal.flags.ignore_permissions = True
		self.deal.insert()

	def tearDown(self):
		frappe.db.rollback()

	def _incoming(self, **over):
		doc = frappe.new_doc("WhatsApp Message")
		doc.update(
			{
				"type": "Incoming",
				"from": "5215559990042",
				"message": "hola",
				"content_type": "text",
				"message_id": frappe.generate_hash(length=10),
				"whatsapp_account": self.acct,
			}
		)
		doc.update(over)
		return doc

	def test_validate_resolves_open_deal_on_real_insert(self):
		with patch(_MPR, return_value={"messages": [{"id": "wamid.mock"}]}):
			doc = self._incoming()
			doc.insert(ignore_permissions=True)
		self.assertEqual(doc.reference_doctype, "CRM Deal")
		self.assertEqual(doc.reference_name, self.deal.name)

	def test_incoming_catalog_order_is_not_attached_by_phone(self):
		with patch(_MPR, return_value={"messages": [{"id": "wamid.mock"}]}):
			doc = self._incoming(content_type="order")
			doc.insert(ignore_permissions=True)
		self.assertFalse(doc.reference_name)

	def test_validate_respects_preset_reference(self):
		other = frappe.get_doc({"doctype": "CRM Deal", "status": _open_status()})
		other.flags.ignore_permissions = True
		other.insert()
		with patch(_MPR, return_value={"messages": [{"id": "wamid.mock"}]}):
			doc = self._incoming(reference_doctype="CRM Deal", reference_name=other.name)
			doc.insert(ignore_permissions=True)
		self.assertEqual(doc.reference_name, other.name)


def _ensure_account(account_name: str, phone_id: str, incoming: bool = False, outgoing: bool = False) -> str:
	"""A minimal WhatsApp Account fixture (no default flags unless asked, so it never disturbs the site's real defaults)."""
	if frappe.db.exists("WhatsApp Account", account_name):
		return account_name
	acct = frappe.get_doc(
		{
			"doctype": "WhatsApp Account",
			"account_name": account_name,
			"status": "Active",
			"url": "https://graph.facebook.com",
			"version": "v19.0",
			"phone_id": phone_id,
			"business_id": f"{phone_id}_biz",
			"app_id": f"{phone_id}_app",
			"webhook_verify_token": f"{phone_id}_vt",
			"is_default_incoming": 1 if incoming else 0,
			"is_default_outgoing": 1 if outgoing else 0,
		}
	)
	acct.insert(ignore_permissions=True)
	# notify()/send_outgoing read get_password("token") BEFORE the (mocked) HTTP
	# call — a fake token keeps the send path off a real credential.
	from frappe.utils.password import set_encrypted_password

	set_encrypted_password("WhatsApp Account", acct.name, "lab-fake-token", "token")
	return acct.name


class TestConversationSignals(unittest.TestCase):
	# The Webchat visitor helpers, reused as plain functions (not their tests). No module-level
	# name holds TestWebchat itself: the loader would collect and run its tests here again.
	configure = TestWebchat.configure
	request = TestWebchat.request
	rpc = TestWebchat.rpc
	send = TestWebchat.send
	session = TestWebchat.session
	conversation = TestWebchat.conversation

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


class TestConversationThreads(IntegrationTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		frappe.set_user("Administrator")
		cls.prefix = "customer-thread-" + uuid4().hex[:10]
		cls.actor = cls.prefix + "@example.invalid"
		with patch("frappe.sendmail"), patch("frappe.enqueue"):
			frappe.get_doc(
				{
					"doctype": "User",
					"email": cls.actor,
					"first_name": "Fictional operator",
					"enabled": 1,
					"send_welcome_email": 0,
					"roles": [{"role": "Sales User"}],
				}
			).insert()
		cls.shop = (
			frappe.get_doc({"doctype": "Social Shop", "shop_name": cls.prefix, "enabled": 1}).insert().name
		)
		frappe.get_doc(
			{"doctype": "User Permission", "user": cls.actor, "allow": "Social Shop", "for_value": cls.shop}
		).insert()

	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		self.point = "customer_" + uuid4().hex
		frappe.db.savepoint(self.point)
		for target in ("requests.sessions.Session.request", "frappe.sendmail", "frappe.enqueue"):
			self.enterContext(patch(target, side_effect=AssertionError("External action forbidden")))
		self.enterContext(patch("frappe.publish_realtime"))
		self.account_id = "97" + str(int(uuid4().hex[:12], 16))
		self.peer = "5215550198765"
		self.account = frappe.get_doc(
			{
				"doctype": "WhatsApp Account",
				"account_name": self.prefix + uuid4().hex[:6],
				"phone_id": self.account_id,
				"status": "Active",
				"mode": "Demo",
				"doco_shop": self.shop,
				"is_default_incoming": 0,
				"is_default_outgoing": 0,
			}
		).insert()
		frappe.set_user(self.actor)

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback(save_point=self.point)
		super().tearDown()

	def message(self, text="Customer message", peer=None, **fields):
		doc = frappe.get_doc(
			{
				"doctype": "WhatsApp Message",
				"name": uuid4().hex,
				"type": "Incoming",
				"from": peer or self.peer,
				"whatsapp_account": self.account.name,
				"message": text,
				"content_type": "text",
				"creation": "2026-01-01 12:00:00",
				**fields,
			}
		)
		doc.db_insert()
		return doc

	def inquiry(self):
		name = uuid4().hex
		frappe.get_doc(
			{"doctype": "CRM Inquiry", "name": name, "title": "Fictional inquiry", "status": "New"}
		).db_insert()
		return name

	def test_account_metadata_and_explicit_legacy_open(self):
		self.message()
		before = frappe.db.count(control.DOCTYPE)
		account = next(
			a
			for a in api_conversation_threads.list_accounts()["accounts"]
			if a["account_id"] == self.account_id
		)
		self.assertEqual(set(account), {"provider", "account_id", "label", "active"})
		item = api_conversation_threads.list_threads("WhatsApp", self.account_id)["items"][0]
		self.assertFalse(item["materialized"])
		self.assertEqual(frappe.db.count(control.DOCTYPE), before)
		opened = api_conversation_threads.open_thread("WhatsApp", self.account_id, self.peer)
		self.assertEqual(
			(opened["control_state"], opened["bot_enabled"], opened["generation"]), ("Human", 0, 1)
		)
		self.assertFalse(opened["reference_name"])
		self.assertEqual(
			api_conversation_threads.open_thread("WhatsApp", self.account_id, self.peer)["name"],
			opened["name"],
		)
		history = api_conversation_threads.get_history(opened["name"])
		self.assertEqual(history["messages"][0]["content"], "Customer message")
		self.assertFalse(history["conversation"]["send_available"])

	def test_reference_list_preserves_exact_identity_without_materializing(self):
		inquiry = self.inquiry()
		doc = control.get_or_create(
			"WhatsApp", self.account_id, self.peer, reference_doctype="CRM Inquiry", reference_name=inquiry
		)
		other = self.inquiry()
		control.get_or_create(
			"WhatsApp",
			self.account_id,
			"5215550198766",
			reference_doctype="CRM Inquiry",
			reference_name=other,
		)
		before = frappe.db.count(control.DOCTYPE)
		result = api_conversation_threads.list_for_reference("CRM Inquiry", inquiry)
		self.assertEqual(
			[
				(
					i["name"],
					i["provider"],
					i["account_id"],
					i["peer_id"],
					i["control_state"],
					i["materialized"],
				)
				for i in result["items"]
			],
			[(doc.name, "WhatsApp", self.account_id, self.peer, "Human", True)],
		)
		self.assertIsNone(result["next_cursor"])
		self.assertEqual(frappe.db.count(control.DOCTYPE), before)

	def test_reference_list_implies_threads_from_the_record_own_messages(self):
		# A deal whose WhatsApp rows reference it must list that customer's thread
		# even before anyone opened it natively; both spellings of the number are
		# one row, nothing is materialized, and an explicit open turns it into the
		# linked conversation without a duplicate.
		inquiry = self.inquiry()
		self.message(
			"¿Ya está mi equipo?",
			peer="5215550198766",
			reference_doctype="CRM Inquiry",
			reference_name=inquiry,
		)
		self.message(
			"Sí, pase por él",
			type="Outgoing",
			to="525550198766",
			creation="2026-01-01 12:05:00",
			reference_doctype="CRM Inquiry",
			reference_name=inquiry,
			**{"from": None},
		)
		self.message("Unrelated customer", peer="5215550198777")
		before = frappe.db.count(control.DOCTYPE)
		items = api_conversation_threads.list_for_reference("CRM Inquiry", inquiry)["items"]
		self.assertEqual(
			[(i["name"], i["peer_id"], i["materialized"], i["preview"]) for i in items],
			[(None, "5215550198766", False, "Sí, pase por él")],
		)
		self.assertEqual(frappe.db.count(control.DOCTYPE), before)
		opened = api_conversation_threads.open_thread("WhatsApp", self.account_id, "5215550198766")
		items = api_conversation_threads.list_for_reference("CRM Inquiry", inquiry)["items"]
		self.assertEqual([(i["name"], i["materialized"]) for i in items], [(opened["name"], True)])

	def test_converted_deal_lists_the_lead_conversations(self):
		frappe.set_user("Administrator")
		lead, deal = "lead-" + uuid4().hex[:12], "deal-" + uuid4().hex[:12]
		frappe.get_doc({"doctype": "CRM Lead", "name": lead, "first_name": "Fictional"}).db_insert()
		frappe.get_doc({"doctype": "CRM Deal", "name": deal, "lead": lead}).db_insert()
		thread = control.get_or_create(
			"WhatsApp", self.account_id, self.peer, reference_doctype="CRM Lead", reference_name=lead
		)
		self.message(
			"Hola, cotización", peer="5215550198767", reference_doctype="CRM Lead", reference_name=lead
		)
		items = api_conversation_threads.list_for_reference("CRM Deal", deal)["items"]
		self.assertIn(thread.name, [i["name"] for i in items])
		self.assertIn("5215550198767", [i["peer_id"] for i in items])
		other = "deal-" + uuid4().hex[:12]
		frappe.get_doc({"doctype": "CRM Deal", "name": other}).db_insert()
		self.assertEqual(api_conversation_threads.list_for_reference("CRM Deal", other)["items"], [])

	def test_reference_list_denies_unreadable_and_non_crm_records(self):
		with self.assertRaises(frappe.PermissionError):
			api_conversation_threads.list_for_reference("Patient", "private-chart")
		with patch.object(api_conversation_threads, "has_permission", return_value=False):
			with self.assertRaises(frappe.PermissionError):
				api_conversation_threads.list_for_reference("CRM Inquiry", self.inquiry())

	def test_reference_list_rechecks_account_access(self):
		inquiry = self.inquiry()
		control.get_or_create(
			"WhatsApp", self.account_id, self.peer, reference_doctype="CRM Inquiry", reference_name=inquiry
		)
		frappe.db.delete("User Permission", {"user": self.actor, "allow": "Social Shop"})
		self.assertEqual(api_conversation_threads.list_for_reference("CRM Inquiry", inquiry)["items"], [])

	def test_reference_cursor_cannot_be_reused_for_another_record(self):
		inquiry, other = self.inquiry(), self.inquiry()
		cursor = api_conversation_threads._next("a" * 64, ["reference_threads", "CRM Inquiry", inquiry])
		with self.assertRaises(frappe.ValidationError):
			api_conversation_threads.list_for_reference("CRM Inquiry", other, cursor=cursor)

	def test_exact_account_peer_no_phone_suffix_or_default_fallback(self):
		self.message(peer="5215550198766")
		self.message(peer=self.peer, whatsapp_account=None, message="Default account secret")
		with self.assertRaises(frappe.PermissionError):
			api_conversation_threads.open_thread("WhatsApp", self.account_id, self.peer)
		self.assertEqual(
			[
				r["peer_id"]
				for r in api_conversation_threads.list_threads("WhatsApp", self.account_id)["items"]
			],
			["5215550198766"],
		)
		for value in ("+" + self.peer, self.peer[-10:], "not-a-peer"):
			with (
				self.subTest(value=value),
				self.assertRaises((frappe.PermissionError, frappe.ValidationError)),
			):
				api_conversation_threads.open_thread("WhatsApp", self.account_id, value)

	def test_whatsapp_reply_spelling_joins_the_customer_thread(self):
		# Meta delivers a Mexican customer as 521…; frappe_whatsapp stores our
		# replies to 52…. One phone: one thread, replies inside it, and a template
		# send shows its rendered body instead of an empty bubble. The thread is
		# named after the Contact owning the number, else the WhatsApp profile name.
		peer, reply_to = "5215550198766", "525550198766"
		template = "tpl_" + uuid4().hex[:8]
		frappe.get_doc(
			{
				"doctype": "WhatsApp Templates",
				"name": template,
				"template_name": template,
				"template": "Listo {{1}}, folio {{2}}",
				"language_code": "es",
			}
		).db_insert()
		self.message("Hola, ¿ya quedó?", peer=peer, profile_name="Pablo H.")
		self.message(
			"",
			type="Outgoing",
			to=reply_to,
			template=template,
			creation="2026-01-01 12:05:00",
			template_parameters=json.dumps(["Pablo", "RO-1"]),
			**{"from": None},
		)
		threads = api_conversation_threads.list_threads("WhatsApp", self.account_id)["items"]
		self.assertEqual([t["peer_id"] for t in threads], [peer])
		self.assertEqual(threads[0]["display_name"], "Pablo H.")
		self.assertEqual(threads[0]["preview"], "Listo Pablo, folio RO-1")
		opened = api_conversation_threads.open_thread("WhatsApp", self.account_id, peer)
		history = api_conversation_threads.get_history(opened["name"])
		self.assertEqual(
			[(m["direction"], m["content"]) for m in history["messages"]],
			[("in", "Hola, ¿ya quedó?"), ("out", "Listo Pablo, folio RO-1")],
		)
		frappe.get_doc(
			{
				"doctype": "Contact",
				"name": "contact_" + uuid4().hex[:8],
				"first_name": "Pablo",
				"full_name": "Pablo Hernández",
				"mobile_no": "+52 1 555 019 8766",
			}
		).db_insert()
		self.assertEqual(
			api_conversation_threads.get_history(opened["name"])["conversation"]["display_name"],
			"Pablo Hernández",
		)
		self.assertEqual(
			api_conversation_threads.list_threads("WhatsApp", self.account_id)["items"][0]["display_name"],
			"Pablo Hernández",
		)

	def test_denied_sources_never_supply_preview_body_attachment_or_count(self):
		inquiry = self.inquiry()
		self.message("Readable older")
		self.message(
			"CLINICAL SECRET",
			reference_doctype="Patient",
			reference_name="private-chart",
			attach="https://private.invalid/chart",
			creation="2026-03-01 12:00:00",
		)
		for i in range(205):
			self.message(
				"DENIED SECRET",
				reference_doctype="CRM Inquiry",
				reference_name=inquiry,
				creation=f"2026-02-01 12:00:{i % 60:02}",
			)
		with patch.object(api_conversation_threads, "has_permission", return_value=False):
			result = api_conversation_threads.list_threads("WhatsApp", self.account_id)
			self.assertEqual(result["items"][0]["preview"], "Readable older")
			self.assertNotIn("count", result)
			opened = api_conversation_threads.open_thread("WhatsApp", self.account_id, self.peer)
			page, messages = api_conversation_threads.get_history(opened["name"]), []
			while True:
				messages.extend(page["messages"])
				if not page["next_cursor"]:
					break
				page = api_conversation_threads.get_history(opened["name"], cursor=page["next_cursor"])
			self.assertEqual([m["content"] for m in messages], ["Readable older"])

	def test_only_denied_history_does_not_materialize(self):
		self.message("CLINICAL SECRET", reference_doctype="Patient", reference_name="private-chart")
		self.assertEqual(api_conversation_threads.list_threads("WhatsApp", self.account_id)["items"], [])
		with self.assertRaises(frappe.PermissionError):
			api_conversation_threads.open_thread("WhatsApp", self.account_id, self.peer)

	def test_private_disabled_principal_and_historical_assistant_are_excluded(self):
		self.message()
		opened = api_conversation_threads.open_thread("WhatsApp", self.account_id, self.peer)
		frappe.get_doc(
			{
				"doctype": "Asistente Canal",
				"name": uuid4().hex,
				"channel": "WhatsApp",
				"external_id": self.peer,
				"enabled": 0,
				"user": self.actor,
				"role": "Asistente",
			}
		).db_insert()
		self.assertEqual(api_conversation_threads.list_threads("WhatsApp", self.account_id)["items"], [])
		with self.assertRaises(frappe.PermissionError):
			api_conversation_threads.get_history(opened["name"])
		with self.assertRaises(frappe.PermissionError):
			assert_customer_peer("WhatsApp", self.peer)
		history_peer = "5215550198767"
		frappe.get_doc(
			{"doctype": "Books Chat Log", "name": uuid4().hex, "chat_id": "wa:" + history_peer}
		).db_insert()
		with self.assertRaises(frappe.PermissionError):
			assert_customer_peer("WhatsApp", history_peer)
		assert_customer_peer("WhatsApp", history_peer + "1")

	def test_current_shop_revocation_and_moved_account_deny(self):
		self.message()
		opened = api_conversation_threads.open_thread("WhatsApp", self.account_id, self.peer)
		frappe.db.delete("User Permission", {"user": self.actor, "allow": "Social Shop"})
		self.assertNotIn(
			self.account_id, [a["account_id"] for a in api_conversation_threads.list_accounts()["accounts"]]
		)
		with self.assertRaises(frappe.PermissionError):
			api_conversation_threads.get_history(opened["name"])

	def test_denied_core_reference_never_reappears_as_legacy_thread(self):
		self.message()
		doc = control.get_or_create("WhatsApp", self.account_id, self.peer)
		frappe.db.set_value(
			control.DOCTYPE, doc.name, {"reference_doctype": "Patient", "reference_name": "private-chart"}
		)
		self.assertEqual(api_conversation_threads.list_threads("WhatsApp", self.account_id)["items"], [])
		with self.assertRaises(frappe.PermissionError):
			api_conversation_threads.open_thread("WhatsApp", self.account_id, self.peer)

	def test_cursors_are_account_user_bound_and_history_has_no_duplicates(self):
		for i in range(4):
			self.message(str(i), creation=f"2026-01-01 12:00:0{i}")
		opened = api_conversation_threads.open_thread("WhatsApp", self.account_id, self.peer)
		first = api_conversation_threads.get_history(opened["name"], limit=2)
		second = api_conversation_threads.get_history(opened["name"], cursor=first["next_cursor"], limit=2)
		self.assertEqual([m["content"] for m in second["messages"] + first["messages"]], ["0", "1", "2", "3"])
		self.assertIsNone(second["next_cursor"])
		frappe.set_user("Administrator")
		with self.assertRaises(frappe.ValidationError):
			api_conversation_threads.get_history(opened["name"], cursor=first["next_cursor"])

	def test_remote_attachment_is_withheld_and_html_stays_plain_text(self):
		self.message(
			'<img src=x onerror="alert(1)">', attach="https://provider.invalid/secret", content_type="image"
		)
		opened = api_conversation_threads.open_thread("WhatsApp", self.account_id, self.peer)
		message = api_conversation_threads.get_history(opened["name"])["messages"][0]
		self.assertIsNone(message["attach"])
		self.assertTrue(message["attachment_restricted"])
		self.assertEqual(message["content"], '<img src=x onerror="alert(1)">')

	def test_messenger_and_instagram_keep_exact_page_platform_and_peer(self):
		page_id, ig_id = self.account_id + "1", self.account_id + "2"
		page = frappe.get_doc(
			{
				"doctype": "Messenger Page",
				"name": uuid4().hex,
				"page_name": "Fictional page",
				"page_id": page_id,
				"ig_account_id": ig_id,
				"enabled": 1,
				"shop": self.shop,
			}
		)
		page.db_insert()
		for platform in ("Messenger", "Instagram"):
			frappe.get_doc(
				{
					"doctype": "Messenger Message",
					"name": uuid4().hex,
					"direction": "Incoming",
					"platform": platform,
					"page_id": page_id,
					"psid": self.peer,
					"content": platform + " exact",
					"content_type": "text",
				}
			).db_insert()
		for provider, identity in (("Messenger", page_id), ("Instagram", ig_id)):
			with self.subTest(provider=provider):
				result = api_conversation_threads.list_threads(provider, identity)
				self.assertEqual(result["items"][0]["preview"], provider + " exact")
				opened = api_conversation_threads.open_thread(provider, identity, self.peer)
				self.assertEqual(
					[m["content"] for m in api_conversation_threads.get_history(opened["name"])["messages"]],
					[provider + " exact"],
				)

	def test_actions_and_requests_are_safe_projections(self):
		self.message()
		opened = api_conversation_threads.open_thread("WhatsApp", self.account_id, self.peer)
		self.assertIn("take", opened["allowed_actions"])
		control.apply_control(opened["name"], "take", 1, uuid4().hex)
		self.assertTrue(
			api_conversation_threads.get_history(opened["name"])["conversation"]["send_available"]
		)
		frappe.set_user("Administrator")
		control.apply_control(opened["name"], "request", 2, uuid4().hex, reason="PRIVATE REASON")
		detail = api_conversation_threads.get_history(opened["name"])["conversation"]
		self.assertEqual(detail["control_requests"][0]["actor_user"], "Administrator")
		self.assertNotIn("reason", detail["control_requests"][0])

	def test_native_reply_response_loss_reuses_one_durable_row(self):
		from crm.api import outbox

		self.message()
		opened = api_conversation_threads.open_thread("WhatsApp", self.account_id, self.peer)
		control.apply_control(opened["name"], "take", 1, uuid4().hex)
		request = uuid4().hex
		body = {"type": "text", "text": "Fictional customer reply <script>inert</script>"}
		first = outbox.queue_message(opened["name"], 2, request, body)
		# Simulate loss of the first response: client repeats the exact frozen request.
		second = outbox.queue_message(opened["name"], 2, request, body)
		self.assertEqual(first["name"], second["name"])
		self.assertEqual(frappe.db.count(outbox.DOCTYPE, {"conversation": opened["name"]}), 1)
		self.assertEqual(first["state"], "Queued")
		control.apply_control(opened["name"], "release", 2, uuid4().hex)
		self.assertFalse(
			api_conversation_threads.get_history(opened["name"])["conversation"]["send_available"]
		)
		replay = outbox.queue_message(opened["name"], 2, request, body)
		self.assertEqual(replay["name"], first["name"])
		with self.assertRaises((frappe.PermissionError, frappe.TimestampMismatchError)):
			outbox.queue_message(opened["name"], 2, uuid4().hex, body)
		self.assertEqual(frappe.db.count(outbox.DOCTYPE, {"conversation": opened["name"]}), 1)


class TestConversationThreadsCore(IntegrationTestCase):
	def test_absent_optional_apps_returns_empty_capability(self):
		frappe.set_user("Administrator")
		with patch.object(api_conversation_threads, "_channel_available", return_value=False):
			self.assertEqual(api_conversation_threads.list_accounts()["accounts"], [])
			assert_customer_peer("WhatsApp", "5215550100000")

	def test_real_core_only_capability_when_optional_apps_absent(self):
		frappe.set_user("Administrator")
		if not {"frappe_whatsapp", "doco_marketing"}.intersection(frappe.get_installed_apps()):
			self.assertEqual(api_conversation_threads.list_accounts()["accounts"], [])

	def test_guest_is_denied(self):
		frappe.set_user("Guest")
		try:
			with self.assertRaises(frappe.PermissionError):
				api_conversation_threads.list_accounts()
		finally:
			frappe.set_user("Administrator")
