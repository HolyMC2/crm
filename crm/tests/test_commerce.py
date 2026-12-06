"""Catalog governance through native SQL and the actual catalog adapter.

Isolated full-graph suite. Item eligibility is never mocked. Provider responses
and processed-receipt evidence are controlled doubles; no network effects or
real commit/fence-concurrency claim is made by these transaction fixtures.

Native CRM → canonical ERP order → payment/POS continuation.

Full graph suite: no finance or permission mocks, no provider calls. The Doco
fixture supplies real ERP company/taxes/items/register/shift/terminal records.

Deal order context degrades when a companion adapter is not deployed yet.

Native order proof → existing conversation context, without money effects.
"""

import hashlib
import json
import sys
import time
import unittest
from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

import frappe
from frappe.custom.doctype.property_setter.property_setter import make_property_setter
from frappe.tests import IntegrationTestCase
from frappe.utils import now_datetime
from frappe_whatsapp import native_outbox
from frappe_whatsapp.webhook_receipts import record_events

from crm.api import (
	automation,
	catalog_commerce,
	commerce,
	conversation_threads,
	conversations,
	outbox,
	outbox_delivery,
	webchat,
)
from crm.api import conversations as control
from crm.tests import test_conversations as protocol
from crm.tests.companion import fixture, skip_if_missing

CatalogFixture, MISSING_CATALOG = fixture("doco_meta_catalog.tests.test_commerce", "CatalogFixture")


@skip_if_missing(MISSING_CATALOG)
class TestCatalogOutbox(CatalogFixture, unittest.TestCase):
	def queue(self, request_id=None, generation=2, **selection):
		return catalog_commerce.queue_catalog(
			self.conversation.name, generation, request_id or uuid4().hex, **self.selection(**selection)
		)

	def worker(self, name):
		# Native SQL/state transitions; transaction checkpoints stay inside the test savepoint.
		with patch.object(frappe.db, "rollback"):
			outbox.dispatch_intent(name)

	def accepted(self, name):
		def provider(intent, payload):
			self.assertEqual((intent.doctype, intent.name), (outbox.DOCTYPE, name))
			outbox.require_dispatch(
				intent.name, "WhatsApp", self.account.phone_id, self.peer, payload=payload
			)
			return {"state": "Accepted", "provider_message_id": "wamid.catalog-" + uuid4().hex}

		with patch.object(native_outbox, "send_frozen", side_effect=provider) as send:
			self.worker(name)
		send.assert_called_once()
		intent = outbox._load(name)
		self.assertEqual(intent.state, "Accepted", intent.reason_code)
		return intent

	def assert_blocked_before_provider(self, name, reason):
		with patch.object(
			native_outbox, "send_frozen", side_effect=AssertionError("Provider reached")
		) as send:
			self.worker(name)
		send.assert_not_called()
		intent = outbox._load(name)
		self.assertEqual((intent.state, intent.reason_code), ("Blocked", reason))

	def test_catalog_and_text_request_namespaces_are_distinct(self):
		request = uuid4().hex
		text = outbox.queue_message(self.conversation.name, 2, request, {"type": "text", "text": "Reply"})
		catalog = self.queue(request_id=request)
		self.assertNotEqual(text["name"], catalog["name"])
		self.assertEqual(frappe.db.count(outbox.DOCTYPE, {"conversation": self.conversation.name}), 2)

	def test_exact_request_replay_creates_one_intent_and_one_provider_attempt(self):
		request = uuid4().hex
		first = self.queue(request_id=request)
		self.assertEqual(self.queue(request_id=request)["name"], first["name"])
		self.accepted(first["name"])
		self.assertEqual(self.queue(request_id=request)["state"], "Accepted")
		with patch.object(native_outbox, "send_frozen") as send:
			self.worker(first["name"])
		send.assert_not_called()
		self.assertEqual(frappe.db.count(outbox.DOCTYPE, {"conversation": self.conversation.name}), 1)
		with self.assertRaises(frappe.ValidationError):
			self.queue(request_id=request, body="Different message")

	def test_exact_replay_survives_current_unpublication_and_missing_adapter(self):
		request = uuid4().hex
		name = self.queue(request_id=request)["name"]
		self.accepted(name)
		frappe.db.set_value("Item", self.item.name, "publish_on_web", 0)
		with patch.object(catalog_commerce, "adapter", return_value=None):
			replay = self.queue(request_id=request)
		self.assertEqual((replay["name"], replay["state"]), (name, "Accepted"))

	def test_stale_generation_and_non_owner_cannot_create_catalog_intent(self):
		with self.assertRaises(frappe.TimestampMismatchError):
			self.queue(generation=1)
		other = frappe.get_doc(
			{
				"doctype": "User",
				"email": "catalog-owner-" + self.key + "@example.invalid",
				"first_name": "Catalog owner",
				"send_welcome_email": 0,
				"roles": [{"role": "System Manager"}],
			}
		).insert()
		conversations.apply_control(self.conversation.name, "transfer", 2, uuid4().hex, owner=other.name)
		with self.assertRaises(frappe.PermissionError):
			self.queue(generation=3)
		self.assertEqual(frappe.db.count(outbox.DOCTYPE, {"conversation": self.conversation.name}), 0)

	def test_unavailable_adapter_is_explicit_and_new_request_fails(self):
		with patch.object(catalog_commerce, "adapter", return_value=None):
			context = catalog_commerce.get_context(self.conversation.name)
			self.assertEqual((context["available"], context["reason_code"]), (False, "adapter_unavailable"))
			self.assertFalse(any(context["capabilities"].values()))
			with self.assertRaises(frappe.ValidationError):
				self.queue()

	def test_control_generation_change_cancels_before_catalog_transport(self):
		name = self.queue()["name"]
		conversations.apply_control(self.conversation.name, "release", 2, uuid4().hex)
		with patch.object(native_outbox, "send_frozen") as send:
			self.worker(name)
		send.assert_not_called()
		intent = outbox._load(name)
		self.assertEqual((intent.state, intent.reason_code), ("Cancelled", "conversation_changed"))

	def test_unpublished_item_blocks_native_dispatch(self):
		name = self.queue()["name"]
		frappe.db.set_value("Item", self.item.name, "publish_on_web", 0)
		self.assert_blocked_before_provider(name, "catalog_item_unavailable")

	def test_changed_catalog_blocks_native_dispatch(self):
		name = self.queue()["name"]
		frappe.db.set_single_value("Meta Catalog Settings", "catalog_id", "9900098765")
		self.assert_blocked_before_provider(name, "catalog_configuration_changed")

	def test_missing_adapter_blocks_native_dispatch(self):
		name = self.queue()["name"]
		with patch.object(catalog_commerce, "adapter", return_value=None):
			self.assert_blocked_before_provider(name, "catalog_adapter_unavailable")

	def test_expired_service_window_blocks_catalog_even_when_item_is_available(self):
		name = self.queue()["name"]
		frappe.db.set_value("Meta Webhook Receipt", self.inbound_name, "state", "Failed")
		self.inbound(timestamp=int(time.time()) - 86401)
		self.assert_blocked_before_provider(name, "customer_window_unverified")

	def test_gateway_guard_rechecks_item_and_binding_after_worker_eligibility(self):
		other = self.new_account()
		for field, value in (
			("publish_on_web", 0),
			("catalog_id", "9900098765"),
			("whatsapp_account", other.name),
		):
			with self.subTest(field=field):
				name = self.queue()["name"]

				def provider(intent_name, payload):
					if field == "publish_on_web":
						frappe.db.set_value("Item", self.item.name, field, value)
					else:
						frappe.db.set_single_value("Meta Catalog Settings", field, value)
					with self.assertRaises(frappe.PermissionError):
						outbox.require_dispatch(
							intent_name, "WhatsApp", self.account.phone_id, self.peer, payload=payload
						)
					return {"state": "Blocked", "reason_code": "catalog_changed_before_http"}

				with patch.object(native_outbox, "send_frozen", side_effect=provider):
					self.worker(name)
				self.assertEqual(outbox._load(name).state, "Blocked")
				frappe.db.set_value("Item", self.item.name, "publish_on_web", 1)
				frappe.db.set_single_value(
					"Meta Catalog Settings",
					{"catalog_id": "9900012345", "whatsapp_account": self.account.name},
				)

	def test_uncertain_provider_outcome_is_unknown_and_never_retryable(self):
		name = self.queue()["name"]
		with patch.object(native_outbox, "send_frozen", side_effect=TimeoutError("Response lost")) as send:
			self.worker(name)
			self.worker(name)
		send.assert_called_once()
		self.assertEqual(outbox._load(name).state, "Unknown")
		self.assertFalse(outbox.get_intent(name)["can_retry"])
		with self.assertRaises(frappe.ValidationError):
			outbox.retry_intent(name)

	def receipt(self, intent, *, account_id=None, app_id=None):
		entry = {
			"id": intent.provider_message_id,
			"status": "delivered",
			"recipient_id": self.peer,
			"timestamp": str(int(time.time())),
		}
		phone_id = account_id or self.account.phone_id
		name = record_events(
			[
				{
					"provider": "WhatsApp",
					"account_id": phone_id,
					"app_id": app_id or self.account.app_id,
					"event_type": "status",
					"event_id": conversations._digest([entry["id"], entry["status"], entry["timestamp"]]),
					"payload": {
						"business_id": self.account.business_id,
						"change": {
							"field": "messages",
							"value": {
								"messaging_product": "whatsapp",
								"metadata": {"phone_number_id": phone_id},
								"statuses": [entry],
							},
						},
					},
				}
			]
		)[0]
		frappe.db.set_value(
			"Meta Webhook Receipt",
			name,
			{
				"state": "Processing",
				"attempts": 1,
				"lease_until": now_datetime() + timedelta(minutes=5),
			},
		)
		return name

	def fold(self, receipt):
		before = frappe.flags.get("meta_webhook_receipt")
		frappe.flags.meta_webhook_receipt = receipt
		try:
			return outbox_delivery.apply_delivery_receipt(receipt)
		finally:
			frappe.flags.meta_webhook_receipt = before

	def test_delivery_evidence_survives_later_catalog_and_item_changes(self):
		intent = self.accepted(self.queue()["name"])
		frappe.db.set_value("Item", self.item.name, "publish_on_web", 0)
		frappe.db.set_single_value("Meta Catalog Settings", {"catalog_id": "9900098765", "enabled": 0})
		with patch.object(catalog_commerce, "adapter", return_value=None):
			result = self.fold(self.receipt(intent))
		self.assertEqual((result["matched"], result["intent_state"]), (True, "Delivered"))

	def test_delivery_rejects_wrong_account_app_and_current_app_rebinding(self):
		intent = self.accepted(self.queue()["name"])
		for kwargs in ({"account_id": "9900000000"}, {"app_id": "9909999"}):
			with self.subTest(kwargs=kwargs), self.assertRaises(outbox_delivery.DeliveryError):
				self.fold(self.receipt(intent, **kwargs))
		frappe.db.set_value("WhatsApp Account", self.account.name, "app_id", "9909999")
		with self.assertRaises(outbox_delivery.DeliveryError):
			self.fold(self.receipt(intent, app_id="9909999"))
		self.assertEqual(outbox._load(intent.name).state, "Accepted")

	def test_existing_text_intent_fingerprint_contract_does_not_change(self):
		name = outbox.queue_message(
			self.conversation.name, 2, uuid4().hex, {"type": "text", "text": "Old text"}
		)["name"]
		intent = outbox._load(name)
		# Explicit pre-catalog field order is an external compatibility fixture, not
		# a re-export of IMMUTABLE which would silently bless a breaking addition.
		fields = (
			"action_key",
			"conversation",
			"conversation_generation",
			"provider",
			"account_id",
			"peer_id",
			"actor_user",
			"origin",
			"purpose",
			"source_doctype",
			"source_name",
			"source_action",
			"run_name",
			"payload",
		)
		body = json.dumps(
			[intent.get(field) or None for field in fields],
			ensure_ascii=False,
			sort_keys=True,
			separators=(",", ":"),
		)
		self.assertEqual(intent.payload_hash, hashlib.sha256(body.encode()).hexdigest())
		self.assertTrue(intent.source_action.startswith("manual_reply:"))
		self.accepted(name)


OrderCheckoutFixture, MISSING_CHECKOUT = fixture(
	"doco.docoutils.test_order_checkout_native", "OrderCheckoutFixture"
)

configure_company, MISSING_PAYMENTS = fixture(
	"mercadopago_connector.tests.test_order_payments_native", "configure_company"
)


@skip_if_missing(MISSING_CHECKOUT, MISSING_PAYMENTS)
class TestCommerceBroker(OrderCheckoutFixture, IntegrationTestCase):
	def setUp(self):
		super().setUp()
		self.assertIn("mercadopago_connector", frappe.get_installed_apps())
		configure_company(self.company.name)

	def payment_review(self, order):
		review = commerce.preview_payment_link(order.name)
		self.tokens.append(commerce._review_key(review["review_hash"]))
		return review

	def test_read_context_and_payment_preview_have_no_order_or_financial_effect(self):
		order = self.make_order(tax=True, discount=10)
		before = {
			dt: frappe.db.count(dt)
			for dt in (
				"Payment Request",
				"Payment Entry",
				"MercadoPago Order",
				"POS Charge Request",
				"Sales Invoice",
			)
		}
		context = commerce.get_context(sales_order=order.name)["selected"]
		review = self.payment_review(order)
		self.assertEqual(order.reload().docstatus, 0)
		self.assertTrue(review["requires_submit"])
		self.assertEqual(review["effect"], "submit_order_and_request_link")
		self.assertEqual(float(review["amount"]), order.grand_total)
		self.assertEqual(context["billing"]["state"], "Pending")
		self.assertEqual(context["delivery"]["state"], "Pending")
		self.assertEqual(context["payments"], [])
		self.assertIsNone(context["pos_checkout"])
		self.assertEqual(before, {dt: frappe.db.count(dt) for dt in before})

	def test_explicit_submit_and_link_request_replays_after_review_expiry(self):
		order = self.make_order()
		review = self.payment_review(order)
		request_id = uuid4().hex
		first = commerce.request_payment_link(order.name, review["review_hash"], request_id)
		self.assertEqual(order.reload().docstatus, 1)
		self.assertEqual(first["state"], "Queued")
		self.assertIsNone(first["checkout_url"])
		frappe.cache.delete_value(commerce._review_key(review["review_hash"]))
		repeated = commerce.request_payment_link(order.name, review["review_hash"], request_id)
		self.assertEqual(repeated["name"], first["name"])
		self.assertTrue(repeated["replayed"])
		self.assertEqual(frappe.db.count("MercadoPago Order", {"sales_order": order.name}), 1)
		self.assertEqual(
			frappe.db.count(
				"Payment Request", {"reference_doctype": "Sales Order", "reference_name": order.name}
			),
			1,
		)
		self.assertFalse(
			frappe.db.exists(
				"Payment Entry Reference", {"reference_doctype": "Sales Order", "reference_name": order.name}
			)
		)

	def test_stale_review_cannot_submit_or_create_a_payment_intent(self):
		order = self.make_order()
		review = self.payment_review(order)
		order.items[0].rate = 75
		order.save()
		with self.assertRaises(frappe.TimestampMismatchError):
			commerce.request_payment_link(order.name, review["review_hash"], uuid4().hex)
		self.assertEqual(order.reload().docstatus, 0)
		self.assertFalse(frappe.db.exists("MercadoPago Order", {"sales_order": order.name}))

	def test_known_order_cannot_borrow_an_unrelated_deal_context(self):
		order = self.make_order()
		with self.assertRaises(frappe.PermissionError):
			commerce.preview_payment_link(order.name, deal="NOT-THE-SOURCE")

	def test_guest_cannot_view_order_or_review_financial_effect(self):
		order = self.make_order()
		frappe.set_user("Guest")
		with self.assertRaises(frappe.PermissionError):
			commerce.get_context(sales_order=order.name)
		with self.assertRaises(frappe.PermissionError):
			commerce.preview_payment_link(order.name)

	def test_genuinely_zero_order_does_not_create_a_payment_link(self):
		order = self.make_order(rate=0)
		context = commerce.get_context(sales_order=order.name)["selected"]
		self.assertEqual(float(context["total"]), 0)
		with self.assertRaisesRegex(frappe.ValidationError, "no remaining amount"):
			commerce.preview_payment_link(order.name)
		self.assertFalse(frappe.db.exists("MercadoPago Order", {"sales_order": order.name}))

	def test_cashier_receipt_recovers_the_existing_request_after_review_expiry(self):
		order = self.make_order()
		review = commerce.preview_checkout(order.name, self.profile.name)
		first = commerce.queue_checkout(order.name, self.profile.name, review["review_hash"])
		frappe.cache.delete_value(commerce._owner()._review_key(review["review_hash"]))
		context = commerce.get_context(sales_order=order.name)["selected"]
		self.assertEqual(context["pos_checkout"]["charge_request"], first["charge_request"])
		self.assertEqual(context["pos_checkout"]["cashier_url"], first["cashier_url"])
		self.assertEqual(context["pos_checkout"]["state"], "Open")
		self.assertEqual(
			frappe.db.count(
				"POS Charge Request", {"reference_name": order.name, "reference_doctype": "Sales Order"}
			),
			1,
		)

	def test_payment_command_cannot_use_another_orders_receipt(self):
		order = self.make_order()
		review = self.payment_review(order)
		payment = commerce.request_payment_link(order.name, review["review_hash"], uuid4().hex)
		other = self.make_order()
		with self.assertRaises(frappe.PermissionError):
			commerce.cancel_payment(payment["name"], other.name)
		self.assertEqual(frappe.db.get_value("MercadoPago Order", payment["name"], "online_state"), "Queued")


def _missing(name, *args, **kwargs):
	raise ModuleNotFoundError(f"No module named '{name}'", name=name)


class TestCommerceOptionalAdapters(IntegrationTestCase):
	def test_missing_checkout_adapter_reports_unavailable_context(self):
		apps = ["frappe", "erpnext", "doco", "crm"]
		with (
			patch.object(commerce.frappe, "get_installed_apps", return_value=apps),
			patch.object(commerce, "import_module", side_effect=_missing),
		):
			self.assertFalse(commerce._available())
			self.assertIsNone(commerce._payments_modules())
			context = commerce.get_context(deal="any-deal")
		self.assertEqual(context["available"], False)
		self.assertEqual(context["reason_code"], "erp_checkout_unavailable")
		self.assertEqual(context["orders"], [])

	def test_missing_payment_adapter_is_not_installed(self):
		apps = ["frappe", "erpnext", "doco", "mercadopago_connector", "crm"]
		with (
			patch.object(commerce.frappe, "get_installed_apps", return_value=apps),
			patch.object(commerce, "import_module", side_effect=_missing),
		):
			self.assertIsNone(commerce._payments_modules())
			with self.assertRaises(commerce.frappe.ValidationError):
				commerce._payments()


OrderCheckoutFixtureStorefrontSupport, MISSING_CHECKOUT_STOREFRONT_SUPPORT = fixture(
	"doco.docoutils.test_order_checkout_native", "OrderCheckoutFixture"
)


@skip_if_missing(MISSING_CHECKOUT_STOREFRONT_SUPPORT)
class TestStorefrontSupport(OrderCheckoutFixtureStorefrontSupport, IntegrationTestCase):
	request = protocol.TestWebchat.request
	rpc = protocol.TestWebchat.rpc
	failure = protocol.TestWebchat.failure
	session = protocol.TestWebchat.session
	conversation = protocol.TestWebchat.conversation

	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		# Canonical schema setup owns DDL/commits, before any per-test savepoint.
		# Fresh Doco installs may only carry Meta's Item publication flag.
		from doco.docoutils import storefront_schema

		if not storefront_schema.schema_ok():
			result = storefront_schema.ensure(force=True, repair=True)
			if result.get("failed") or not storefront_schema.schema_ok():
				raise RuntimeError("Storefront schema setup is incomplete")

	def setUp(self):
		super().setUp()
		self.enterContext(
			patch("requests.sessions.Session.request", side_effect=AssertionError("No transport"))
		)
		self.enterContext(patch("frappe.sendmail", side_effect=AssertionError("No mail")))
		self.enterContext(patch("frappe.enqueue", side_effect=AssertionError("No queue")))
		self.enterContext(patch.object(webchat, "_rate"))
		# Enabling a profile schedules Doco's «Tienda» workspace rebuild and an edge
		# cache purge. Isolate only this fixture step; the strict enqueue guard stays
		# active for every support action.
		with patch("frappe.enqueue") as fixture_jobs:
			self.shop = frappe.get_doc(
				{
					"doctype": "Storefront Profile",
					"storefront_name": "Support " + self.tag,
					"company": self.company.name,
					"enabled": 1,
					"webshop_enabled": 0,
				}
			).insert()
		for call in fixture_jobs.call_args_list:
			self.assertIn(
				call.args[0],
				{
					"doco.patches.v0_0.create_storefront_workspace.execute",
					"doco.docoutils.storefront_cache.purge_edge",
				},
			)
		self.channel = webchat.configure_channel(
			label="Order support",
			profile=self.shop.name,
			public_origin="https://fictional.example.invalid",
			enabled=1,
		)
		self.capability = self.rpc("bootstrap", channel_id=self.channel["account_id"])["capability"]
		self.order = self.make_order()
		self.token = frappe.generate_hash(length=36)
		self.order.update(
			{
				"is_storefront_order": 1,
				"storefront_order_token": self.token,
				"storefront_profile": self.shop.name,
			}
		)
		self.order.save()

	def share(self, **overrides):
		return self.rpc(
			"share_order",
			**{
				"capability": self.capability,
				"channel_id": self.channel["account_id"],
				"order_token": self.token,
				**overrides,
			},
		)

	def test_ordinary_profile_save_does_not_commit_the_order_transaction(self):
		with patch.object(frappe.db, "commit", side_effect=AssertionError("Profile save committed")):
			self.shop.save()
		self.assertEqual(self.order.reload().storefront_profile, self.shop.name)

	def staff(self, company=None):
		"""Real channel-assigned Sales User; no permission result is mocked."""
		# Native User setup schedules contact creation. Isolate only this fixture
		# step; the strict enqueue guard remains active for every support action.
		with patch("frappe.enqueue") as fixture_jobs:
			actor = frappe.get_doc(
				{
					"doctype": "User",
					"email": f"support-{uuid4().hex}@example.invalid",
					"first_name": "Order support",
					"send_welcome_email": 0,
					"roles": [{"role": "Sales User"}],
				}
			).insert()
		for call in fixture_jobs.call_args_list:
			self.assertEqual(call.args[0], "frappe.core.doctype.user.user.create_contact")
		for allow, value in (
			("CRM Webchat Channel", self.session().channel),
			("Company", company or self.company.name),
		):
			frappe.get_doc(
				{"doctype": "User Permission", "user": actor.name, "allow": allow, "for_value": value}
			).insert()
		self.addCleanup(lambda: frappe.clear_cache(user=actor.name))
		return actor.name

	def test_explicit_share_replay_and_inquiry_preserve_order_and_identity(self):
		before = {
			dt: frappe.db.count(dt)
			for dt in (
				"Sales Order",
				"Sales Invoice",
				"Payment Entry",
				"Payment Request",
				"Customer",
				"Contact",
				"CRM Deal",
				"CRM Lead",
			)
		}
		order_before = self.order.reload().as_dict()
		self.assertEqual(self.share(), {"shared": True, "replayed": False})
		self.assertEqual(self.share(), {"shared": True, "replayed": True})
		doc = frappe.get_doc(control.DOCTYPE, self.conversation())
		self.assertEqual((doc.control_state, doc.bot_enabled, doc.generation), ("Human", 0, 1))
		self.assertFalse(doc.reference_doctype or doc.reference_name or doc.human_owner or doc.department)
		links = json.loads(doc.context_links)
		self.assertEqual(len(links), 1)
		self.assertEqual((links[0]["doctype"], links[0]["name"]), ("Sales Order", self.order.name))
		self.assertEqual(links[0]["source"], "storefront_order_proof")
		self.assertFalse(frappe.db.exists(webchat.MESSAGE, {"conversation": doc.name}))
		self.rpc(
			"send",
			capability=self.capability,
			channel_id=doc.account_id,
			request_id=uuid4().hex,
			text="Necesito ayuda con mi pedido.",
		)
		self.assertEqual(frappe.db.count(webchat.MESSAGE, {"conversation": doc.name}), 1)
		self.assertEqual(self.order.reload().as_dict(), order_before)
		self.assertEqual(before, {dt: frappe.db.count(dt) for dt in before})
		self.assertEqual(
			frappe.db.count(control.EVENT, {"conversation": doc.name, "action": "storefront_order_share"}), 1
		)
		for event in frappe.get_all(control.EVENT, filters={"conversation": doc.name}, fields=["*"]):
			self.assertNotIn(self.token, json.dumps(event, default=str))
			self.assertNotIn(self.capability, json.dumps(event, default=str))

	def test_foreign_profile_and_company_cannot_attach(self):
		for changes in (
			{"storefront_profile": "Foreign shop"},
			{"company": "Foreign company"},
			{"is_storefront_order": 0},
		):
			with self.subTest(changes=changes):
				frappe.db.set_value("Sales Order", self.order.name, changes)
				self.failure(417, self.share)
				self.assertFalse(frappe.db.exists(control.DOCTYPE, self.conversation()))
				frappe.db.set_value(
					"Sales Order",
					self.order.name,
					{
						"storefront_profile": self.shop.name,
						"company": self.company.name,
						"is_storefront_order": 1,
					},
				)

	def test_missing_unknown_malformed_token_has_no_context_effect(self):
		for token in (None, 123, "", "x" * 35, "x" * 37, "../" * 12, uuid4().hex + "abcd"):
			with self.subTest(token_type=type(token).__name__):
				self.failure(417, lambda: self.share(order_token=token))
		self.assertFalse(frappe.db.exists(control.DOCTYPE, self.conversation()))

	def test_disabled_profile_and_rotated_proof_fail_on_replay(self):
		self.share()
		frappe.db.set_value("Storefront Profile", self.shop.name, "enabled", 0)
		self.failure(417, self.share)
		frappe.db.set_value("Storefront Profile", self.shop.name, "enabled", 1)
		frappe.db.set_value(
			"Sales Order", self.order.name, "storefront_order_token", frappe.generate_hash(length=36)
		)
		self.failure(417, self.share)

	def test_expired_revoked_and_wrong_channel_have_no_effect(self):
		with patch.object(webchat, "now_datetime", return_value=self.session().expires_at):
			self.failure(403, self.share)
		other = webchat.configure_channel(
			label="Other", profile=self.shop.name, public_origin="https://other.example.invalid", enabled=1
		)
		self.failure(403, lambda: self.share(channel_id=other["account_id"]))
		self.rpc("revoke", capability=self.capability, channel_id=self.channel["account_id"])
		self.failure(403, self.share)
		self.assertFalse(frappe.db.exists(control.DOCTYPE, self.conversation()))

	def test_paused_bot_control_and_staff_unlink_are_preserved(self):
		session = self.session()
		doc = control.get_or_create("Webchat", session.channel, session.peer_id)
		frappe.db.set_value(control.DOCTYPE, doc.name, {"control_state": "Paused", "generation": 9})
		self.share()
		self.assertEqual((doc.reload().control_state, doc.generation), ("Paused", 9))
		frappe.set_user(self.staff())
		automation.unlink_record(doc.name, "Sales Order", self.order.name, uuid4().hex)
		self.failure(417, self.share)
		self.assertEqual(json.loads(doc.reload().context_links), [])

	def test_closed_new_share_refused_existing_receipt_can_be_read(self):
		session = self.session()
		doc = control.get_or_create("Webchat", session.channel, session.peer_id)
		frappe.db.set_value(control.DOCTYPE, doc.name, "control_state", "Closed")
		self.failure(417, self.share)
		frappe.db.set_value(control.DOCTYPE, doc.name, "control_state", "Human")
		self.share()
		frappe.db.set_value(control.DOCTYPE, doc.name, "control_state", "Closed")
		self.assertTrue(self.share()["replayed"])

	def test_cancelled_order_remains_shareable_without_reactivation(self):
		frappe.db.set_value("Sales Order", self.order.name, {"docstatus": 2, "status": "Cancelled"})
		self.assertTrue(self.share()["shared"])
		self.assertEqual(self.order.reload().docstatus, 2)

	def test_staff_projection_still_requires_native_order_permission(self):
		self.share()
		doc = frappe.get_doc(control.DOCTYPE, self.conversation())
		other_company = frappe.get_doc(
			{
				"doctype": "Company",
				"company_name": "Other support " + self.tag,
				"abbr": "S" + self.tag[:5].upper(),
				"default_currency": "MXN",
				"country": "Mexico",
				"chart_of_accounts": "Standard",
			}
		).insert()
		denied, allowed = self.staff(other_company.name), self.staff()
		frappe.set_user(denied)
		control._authorize(doc)  # Channel access does not lend Sales Order access.
		self.assertFalse(frappe.has_permission("Sales Order", "read", doc=self.order))
		self.assertEqual(control.context_view(doc), [])
		self.assertEqual(conversation_threads._detail(doc)["context_links"], [])
		frappe.set_user(allowed)
		control._authorize(doc)
		self.assertTrue(frappe.has_permission("Sales Order", "read", doc=self.order))
		links = control.context_view(doc)
		self.assertEqual([row["name"] for row in links], [self.order.name])
		self.assertEqual(conversation_threads._detail(doc)["context_links"], links)

	def test_guest_proof_never_labels_customer_or_supplies_staff_authority(self):
		self.share()
		doc = frappe.get_doc(control.DOCTYPE, self.conversation())
		title = frappe.get_meta("Sales Order").get_title_field()
		self.assertTrue(self.order.get(title) and self.order.get(title) != self.order.name)
		frappe.set_user(self.staff())
		self.assertTrue(frappe.has_permission("Sales Order", "read", doc=self.order))
		links = control.context_view(doc)
		self.assertEqual(links[0]["label"], self.order.name)
		self.assertEqual(links[0]["source"], "storefront_order_proof")
		self.assertFalse(control._department_record(doc, frappe.session.user, "sales"))

	def test_context_label_respects_native_title_field_mask(self):
		self.share()
		doc = frappe.get_doc(control.DOCTYPE, self.conversation())
		# Ordinary staff links may use a title, but still honor native masking.
		links = json.loads(doc.context_links)
		links[0]["source"] = "person"
		doc.context_links = json.dumps(links)
		title = frappe.get_meta("Sales Order").get_title_field()
		self.assertTrue(title and title != "name", "ERP Sales Order must supply its native title field")
		make_property_setter("Sales Order", title, "mask", 1, "Check")
		self.permission_doctypes.append("Sales Order")
		frappe.clear_cache(doctype="Sales Order")
		frappe.set_user(self.staff())
		links = control.context_view(doc)
		self.assertEqual(links[0]["label"], self.order.name)

	def test_older_doco_without_adapter_refuses_before_any_context_effect(self):
		with patch.dict(sys.modules, {"doco.docoutils.storefront.support_context": None}):
			self.failure(417, self.share)
		self.assertFalse(frappe.db.exists(control.DOCTYPE, self.conversation()))
		self.assertTrue(self.share()["shared"])

	def test_busy_fence_keeps_retryable_outcome_and_original_receipt(self):
		self.share()
		with patch.object(control, "conversation_fence", side_effect=frappe.TimestampMismatchError):
			self.assertEqual(self.failure(503, self.share)["reason"], "conflict_retry")
		self.assertTrue(self.share()["replayed"])
		self.assertEqual(
			frappe.db.count(
				control.EVENT, {"conversation": self.conversation(), "action": "storefront_order_share"}
			),
			1,
		)

	def test_exact_request_shape_and_post_only(self):
		body = {"channel_id": self.channel["account_id"], "order_token": self.token}
		for raw in (
			json.dumps({**body, "profile": self.shop.name}),
			json.dumps(body)[:-1] + ',"order_token":"' + self.token + '"}',
		):
			with self.request(body, raw=raw.encode(), endpoint="share_order", capability=self.capability):
				webchat.prepare_request()
				self.failure(417, lambda: webchat.share_order(**body))
		with self.request(body, endpoint="share_order", method="GET", capability=self.capability):
			self.failure(417, webchat.prepare_request)
		self.assertFalse(frappe.db.exists(control.DOCTYPE, self.conversation()))
