# Copyright (c) 2026, Doco and contributors
"""Hook-only domain event emission for CRM (zero cross-app Python imports)."""

from __future__ import annotations

from contextlib import suppress
from typing import Any

import frappe
from frappe.utils import flt

SINK_HOOK = "muelle_domain_event_sink"
OUTCOME_TO_EVENT = {
	"Won": "deal.won",
	"Lost": "deal.lost",
}


def emit_domain_event(
	event_type: str,
	*,
	doctype: str,
	name: str,
	party: str | None = None,
	amount: float | None = None,
	currency: str | None = None,
	shop: str | None = None,
	actor: str | None = None,
	meta: dict[str, Any] | None = None,
	idempotency_key: str | None = None,
) -> int:
	"""Emit a domain event through `muelle_domain_event_sink`; fail-open no-op when absent."""
	if getattr(frappe.flags, "in_migrate", False) or getattr(frappe.flags, "in_install", False):
		return 0
	try:
		sinks = frappe.get_hooks(SINK_HOOK) or []
	except Exception:
		return 0
	delivered = 0
	for sink_path in sinks:
		try:
			sink = frappe.get_attr(sink_path)
			sink(
				event_type,
				doctype=doctype,
				name=name,
				party=party,
				amount=amount,
				currency=currency,
				shop=shop,
				actor=actor,
				meta=meta,
				idempotency_key=idempotency_key,
			)
			delivered += 1
		except Exception:
			with suppress(Exception):
				frappe.log_error(
					title=f"CRM domain event failed ({event_type})",
					reference_doctype=doctype,
					reference_name=name,
				)
	return delivered


def _deal_status_type(status: str | None) -> str | None:
	if not status:
		return None
	if status in OUTCOME_TO_EVENT:
		return status
	try:
		return frappe.db.get_value("CRM Deal Status", status, "type")
	except Exception:
		return None


def on_deal_update(doc, method=None) -> int:
	"""Emit `deal.won` or `deal.lost` when a CRM Deal enters a Won/Lost outcome status."""
	new_type = _deal_status_type(doc.get("status"))
	event_type = OUTCOME_TO_EVENT.get(new_type or "")
	if not event_type:
		return 0
	before = doc.get_doc_before_save() if hasattr(doc, "get_doc_before_save") else None
	if before is not None and _deal_status_type(before.get("status")) == new_type:
		return 0
	party = doc.get("organization_name") or doc.get("organization") or doc.get("lead_name")
	amount = flt(doc.get("deal_value")) or flt(doc.get("total")) or None
	return emit_domain_event(
		event_type,
		doctype=doc.doctype,
		name=doc.name,
		party=party,
		amount=amount,
		currency=doc.get("currency"),
		actor=doc.get("deal_owner") or getattr(getattr(frappe, "session", None), "user", None),
		meta={
			"status": doc.get("status"),
			"status_type": new_type,
			"lost_reason": doc.get("lost_reason"),
			"organization": doc.get("organization"),
		},
		idempotency_key=f"{event_type}:{doc.doctype}:{doc.name}:{doc.get('status') or ''}",
	)


def on_lead_insert(doc, method=None) -> int:
	"""Emit `lead.created` when a CRM Lead is inserted."""
	party = doc.get("lead_name") or doc.get("organization") or doc.get("first_name")
	return emit_domain_event(
		"lead.created",
		doctype=doc.doctype,
		name=doc.name,
		party=party,
		actor=doc.get("lead_owner") or getattr(getattr(frappe, "session", None), "user", None),
		meta={
			"source": doc.get("source"),
			"status": doc.get("status"),
			"organization": doc.get("organization"),
		},
		idempotency_key=f"lead.created:{doc.doctype}:{doc.name}",
	)
