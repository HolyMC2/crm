"""Keep identities that are not a customer outside customer conversation brokers: the team's own numbers with the assistant, and suppliers' numbers."""

import re

import frappe
from frappe import _

from crm import whatsapp_peer
from crm.utils.doctypes import doctype_exists

# doco.proveedores keeps a supplier's conversation, with its own access; a row here says a number is a supplier's
SUPPLIER_CHANNEL = "Proveedor Canal"
SUPPLIER, UNDECIDED = "Proveedor", "Preguntar"
PEER_SUFFIX = 10


def _supplier_row(peer_id, state):
	digits = re.sub(r"\D", "", str(peer_id or ""))
	if len(digits) < 8 or not doctype_exists(SUPPLIER_CHANNEL):
		return None
	from crm.api import conversations as control

	return frappe.db.get_value(
		SUPPLIER_CHANNEL,
		{"canal": "WhatsApp", "estado": state, "clave": digits[-PEER_SUFFIX:]},
		"name",
		for_update=control._locked(),
	)


def is_supplier_peer(peer_id):
	"""The number is a supplier's: its messages are its own conversation's, and what the shop sends it goes out without a customer conversation."""
	return bool(_supplier_row(peer_id, SUPPLIER))


def is_undecided_peer(provider, peer_id):
	"""The number is on a supplier and on a customer, and the owner has not said whose it is: people answer it, automations do not."""
	return provider == "WhatsApp" and bool(_supplier_row(peer_id, UNDECIDED))


def assert_customer_peer(provider, peer_id):
	from crm.api import conversations as control

	if provider != "WhatsApp":
		return
	if not isinstance(peer_id, str) or not peer_id:
		frappe.throw(_("Invalid customer conversation identity."), frappe.PermissionError)
	if whatsapp_peer.is_user_id(peer_id):
		# Staff are registered by number: one who hides it is known once Meta has tied the two.
		number = (whatsapp_peer.known([peer_id]).get(peer_id) or {}).get("phone")
		if number:
			assert_customer_peer(provider, number)
	if doctype_exists("Asistente Canal"):
		channel = frappe.qb.DocType("Asistente Canal")
		query = (
			frappe.qb.from_(channel)
			.select(channel.name)
			.where(
				(channel.channel == "WhatsApp")
				& ((channel.external_id == peer_id) | channel.address.isin([peer_id, "wa:" + peer_id]))
			)
			.limit(1)
		)
		if control._locked():
			query = query.for_update()
		private = query.run()
		if private:
			_deny()
	for doctype in ("Books Assistant Chat", "Books Chat Log"):
		if doctype_exists(doctype) and frappe.db.get_value(
			doctype, {"chat_id": "wa:" + peer_id}, "name", for_update=control._locked()
		):
			_deny()
	if is_supplier_peer(peer_id):
		_deny()


def _deny():
	# The response does not reveal whether the identity is a current principal,
	# a disabled registration or historical private staff evidence.
	frappe.throw(_("This identity is unavailable for customer conversations."), frappe.PermissionError)


def customer_peer_condition(peer):
	"""SQL counterpart of assert_customer_peer for transcript lists/counts."""
	from frappe.query_builder.functions import Concat
	from pypika.terms import Criterion, ExistsCriterion, Function

	conditions = []
	if doctype_exists("Asistente Canal"):
		channel = frappe.qb.DocType("Asistente Canal")
		conditions.append(
			~ExistsCriterion(
				frappe.qb.from_(channel)
				.select(channel.name)
				.where(
					(channel.channel == "WhatsApp")
					& (
						(channel.external_id == peer)
						| (channel.address == peer)
						| (channel.address == Concat("wa:", peer))
					)
				)
			)
		)
	for doctype in ("Books Assistant Chat", "Books Chat Log"):
		if doctype_exists(doctype):
			table = frappe.qb.DocType(doctype)
			conditions.append(
				~ExistsCriterion(
					frappe.qb.from_(table).select(table.name).where(table.chat_id == Concat("wa:", peer))
				)
			)
	if doctype_exists(SUPPLIER_CHANNEL):
		supplier = frappe.qb.DocType(SUPPLIER_CHANNEL)
		conditions.append(
			~ExistsCriterion(
				frappe.qb.from_(supplier)
				.select(supplier.name)
				.where(
					(supplier.canal == "WhatsApp")
					& (supplier.estado == SUPPLIER)
					& (supplier.clave == Function("RIGHT", peer, PEER_SUFFIX))
				)
			)
		)
	return Criterion.all(conditions)


def private_whatsapp_suffixes():
	"""Trailing ten digits of every WhatsApp identity that is not a customer's (same evidence as customer_peer_condition: assistant registrations of any state, legacy chats, chat history, suppliers' numbers)."""
	ids = set()
	if doctype_exists("Asistente Canal"):
		for row in frappe.get_all(
			"Asistente Canal", filters={"channel": "WhatsApp"}, fields=["external_id", "address"]
		):
			ids.update((row.external_id, row.address))
	for doctype in ("Books Assistant Chat", "Books Chat Log"):
		if doctype_exists(doctype):
			ids.update(
				frappe.get_all(doctype, filters={"chat_id": ["like", "wa:%"]}, pluck="chat_id", distinct=True)
			)
	out = set()
	for value in ids:
		digits = re.sub(r"\D", "", str(value or ""))
		if len(digits) >= 10:
			out.add(digits[-10:])
	if doctype_exists(SUPPLIER_CHANNEL):
		out.update(
			frappe.get_all(SUPPLIER_CHANNEL, filters={"canal": "WhatsApp", "estado": SUPPLIER}, pluck="clave")
		)
	return out
