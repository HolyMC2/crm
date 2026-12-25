# Copyright (c) 2026, Doco México
# For license information, please see license.txt

"""Resultados — the records behind a KPI tile."""

from __future__ import annotations

from collections import defaultdict

import frappe
from frappe import _
from frappe.utils import flt

from crm.resultados_sales import data, sale_lines
from crm.resultados_sales.credit_revenue import provider_share
from crm.resultados_sales.service import (
	attribute_shop,
	build_shop_maps,
	hhmm,
	margin_visible,
	resolve_period,
)

KINDS = ("sales", "cancelled", "returns", "closings", "customers", "credit")
MAX_ROWS = 500


def _readable(doctype: str, names: list[str]) -> set[str]:
	if not names:
		return set()
	frappe.has_permission(doctype, "read", throw=True)
	return set(frappe.get_list(doctype, filters={"name": ["in", names]}, pluck="name", limit_page_length=0))


def _scope(user: str, shop: str | None, company: str | None = None, all_shops: bool = False) -> dict:
	shop_rows = data.scoped_shops(user, shop, company)
	names = [r["name"] for r in shop_rows]
	profiles = data.profile_rows(shop_rows)
	return {
		"shop_rows": shop_rows,
		"shops": ([shop] if shop else names) if all_shops else None,
		"companies": sorted({r["company"] for r in shop_rows if r.get("company")}),
		"maps": build_shop_maps(shop_rows, profiles),
		"profiles": sorted(
			{
				p["pos_profile"]
				for p in profiles
				if p.get("pos_profile") and (not shop or p.get("parent") == shop)
			}
		),
	}


def _invoice_rows(rows: list[dict], scope: dict, shop: str | None) -> list[dict]:
	rows = [r for r in rows if not shop or attribute_shop(r, scope["maps"]) == shop]
	rows = sorted(rows, key=lambda r: (str(r.get("posting_date")), r["name"]), reverse=True)

	by_dt: dict[str, list[dict]] = defaultdict(list)
	for r in rows:
		by_dt[r.get("doctype") or "Sales Invoice"].append(r)

	out: list[dict] = []
	remaining = MAX_ROWS
	for dt in ("Sales Invoice", "POS Invoice"):
		dt_rows = by_dt.get(dt) or []
		if not dt_rows or remaining <= 0:
			continue
		allowed = _readable(dt, [r["name"] for r in dt_rows])
		names = [r["name"] for r in dt_rows if r["name"] in allowed][:remaining]
		if not names:
			continue
		remaining -= len(names)
		meta = frappe.get_meta(dt)
		fields = [
			f
			for f in (
				"name",
				"customer",
				"customer_name",
				"grand_total",
				"posting_date",
				"posting_time",
				"owner",
				"return_against",
				"status",
				"outstanding_amount",
				"is_pos",
			)
			if meta.has_field(f) or f in ("name", "owner")
		]
		has_deal = meta.has_field("crm_deal")
		if has_deal:
			fields.append("crm_deal")
		detail = {r["name"]: r for r in frappe.get_all(dt, filters={"name": ["in", names]}, fields=fields)}
		previews = sale_lines.item_previews(list(detail), doctype=dt)
		paid = sale_lines.payments(list(detail), doctype=dt)
		for n in names:
			if n not in detail:
				continue
			d = detail[n]
			out.append(
				{
					"doctype": dt,
					"name": n,
					"posting_date": str(d["posting_date"]),
					"posting_time": hhmm(d.get("posting_time")),
					"title": d.get("customer_name") or d.get("customer"),
					"amount": flt(d.get("grand_total")),
					"outstanding": flt(d.get("outstanding_amount")),
					"status": d.get("status"),
					"is_pos": True if dt == "POS Invoice" else bool(d.get("is_pos")),
					"owner": d.get("owner"),
					"return_against": d.get("return_against"),
					"items": previews.get(n, {}).get("items", []),
					"items_count": previews.get(n, {}).get("count", 0),
					"payments": paid.get(n, []),
					**({"deal": d.get("crm_deal")} if has_deal and d.get("crm_deal") else {}),
				}
			)
	return sorted(out, key=lambda r: (r["posting_date"], r["posting_time"], r["name"]), reverse=True)


def _credit_rows(rows: list[dict], financed: dict[str, dict], user: str) -> list[dict]:
	"""Each financed ticket with its provider, credit price and, for whom sees margin, what the provider pays the shop."""
	visible = margin_visible(user)
	for row in rows:
		source = financed.get(row["name"]) or {}
		share = provider_share(source)
		price = flt(source.get("customer_offered_price"))
		row["credit"] = {
			"provider": source.get("credit_provider") or "",
			"price": price,
			"missing_price": not price or (visible and share is None),
			**({"pays": None if share is None else round(share, 2)} if visible else {}),
		}
	return rows


def _closings(scope: dict, period: dict) -> list[dict]:
	rows = data.closing_shift_rows(scope["profiles"], period["from"], period["to"])
	allowed = _readable("POS Closing Shift", [r["name"] for r in rows]) if rows else set()
	names = [r["name"] for r in rows if r["name"] in allowed][:MAX_ROWS]
	if not names:
		return []
	difference = {r["name"]: flt(r.get("difference")) for r in rows}
	detail = frappe.get_all(
		"POS Closing Shift",
		filters={"name": ["in", names]},
		fields=["name", "pos_profile", "period_end_date", "owner"],
		order_by="period_end_date desc",
	)
	return [
		{
			"doctype": "POS Closing Shift",
			"name": r["name"],
			"posting_date": str(r["period_end_date"])[:16] if r.get("period_end_date") else "",
			"title": r.get("pos_profile"),
			"amount": difference.get(r["name"], 0.0),
			"owner": r.get("owner"),
		}
		for r in detail
	]


def _customers(scope: dict, shop: str | None, period: dict, user: str) -> list[dict]:
	rows = [
		r
		for r in data.invoice_rows(
			scope["companies"],
			period["from"],
			period["to"],
			shops=scope.get("shops"),
			shop_rows=scope.get("shop_rows"),
			user=user,
		)
		if not r.get("is_return") and (not shop or attribute_shop(r, scope["maps"]) == shop)
	]
	walkin = data.profile_customers(scope["profiles"])
	totals: dict[str, dict] = defaultdict(lambda: {"tickets": 0, "amount": 0.0, "last": ""})
	for r in rows:
		customer = r.get("customer")
		if not customer or customer in walkin:
			continue
		t = totals[customer]
		t["tickets"] += 1
		t["amount"] += flt(r.get("grand_total"))
		t["last"] = max(t["last"], str(r.get("posting_date") or ""))
	allowed = _readable("Customer", list(totals))
	names = sorted((c for c in totals if c in allowed), key=lambda c: -totals[c]["amount"])[:MAX_ROWS]
	if not names:
		return []
	new = data.customers_created(names, period["from"], period["to"])
	labels = dict(
		frappe.get_all(
			"Customer", filters={"name": ["in", names]}, fields=["name", "customer_name"], as_list=True
		)
	)
	return [
		{
			"doctype": "Customer",
			"name": c,
			"posting_date": totals[c]["last"],
			"title": labels.get(c) or c,
			"amount": totals[c]["amount"],
			"tickets": totals[c]["tickets"],
			"is_new": c in new,
		}
		for c in names
	]


def period_documents(
	user: str,
	kind: str,
	date_from: str | None,
	date_to: str | None,
	shop: str | None,
	*,
	company: str | None = None,
	all_shops: bool = False,
) -> dict:
	"""The records behind a tile."""
	if kind not in KINDS:
		frappe.throw(_("Invalid document list: {0}.").format(kind))
	period = resolve_period(date_from, date_to)
	scope = _scope(user, shop, company, all_shops)
	if kind == "cancelled":
		rows = _invoice_rows(
			data.cancelled_rows(
				scope["companies"],
				period["from"],
				period["to"],
				shops=scope["shops"],
				shop_rows=scope["shop_rows"],
				user=user,
			),
			scope,
			shop,
		)
	elif kind in ("sales", "returns"):
		source = data.invoice_rows(
			scope["companies"],
			period["from"],
			period["to"],
			shops=scope["shops"],
			shop_rows=scope["shop_rows"],
			user=user,
		)
		returns = kind == "returns"
		rows = _invoice_rows([r for r in source if bool(r.get("is_return")) == returns], scope, shop)
	elif kind == "credit":
		source = data.invoice_rows(
			scope["companies"],
			period["from"],
			period["to"],
			shops=scope["shops"],
			shop_rows=scope["shop_rows"],
			user=user,
		)
		financed = {r["name"]: r for r in source if r.get("is_financed") and not r.get("is_return")}
		rows = _credit_rows(_invoice_rows(list(financed.values()), scope, shop), financed, user)
	elif kind == "closings":
		rows = _closings(scope, period)
	else:
		rows = _customers(scope, shop, period, user)
	return {"kind": kind, "from": period["from"], "to": period["to"], "shop": shop or None, "rows": rows}
