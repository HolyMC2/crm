# Copyright (c) 2026, Doco México
# For license information, please see license.txt

"""Resultados — item-line aggregation (pure maths, no database)."""

from __future__ import annotations

from collections import defaultdict

from frappe.utils import flt

from crm.resultados_sales.controls import kpi as _kpi
from crm.resultados_sales.controls import line_discount, pct_delta
from crm.resultados_sales.credit_revenue import spread

TOP_GROUPS = 8
TOP_ITEMS = 10


def aggregate_items(
	rows: list[dict],
	current_names: set[str],
	prev_names: set[str],
	share_of: dict[str, float] | None = None,
) -> dict:
	"""rows: Sales Invoice Item joined rows for BOTH windows (parent, item_code, item_name, item_group, qty, amount, base_net_amount, incoming_rate, discount_amount, distributed_discount_amount, mercado_financed)."""
	extra = _provider_extra(rows, share_of or {})
	net_all = 0.0
	net_charged = 0.0
	net_with_cost = 0.0
	cost = 0.0
	prev_net_with_cost = 0.0
	prev_cost = 0.0
	discount = 0.0
	groups: dict[str, dict] = defaultdict(
		lambda: {"amount": 0.0, "qty": 0.0, "prev_amount": 0.0, "net_with_cost": 0.0, "cost": 0.0}
	)
	items: dict[str, dict] = defaultdict(
		lambda: {
			"item_name": "",
			"item_group": "",
			"amount": 0.0,
			"qty": 0.0,
			"net_with_cost": 0.0,
			"cost": 0.0,
		}
	)

	for n, r in enumerate(rows):
		parent = r["parent"]
		net = flt(r.get("base_net_amount")) + extra.get(n, 0.0)
		qty = flt(r.get("qty"))
		rate = flt(r.get("incoming_rate"))
		grp = r.get("item_group") or "—"
		if parent in current_names:
			net_all += net
			net_charged += flt(r.get("base_net_amount"))
			discount += line_discount(r)
			g = groups[grp]
			it = items[r["item_code"]]
			if rate > 0:
				net_with_cost += net
				cost += rate * qty
				g["net_with_cost"] += net
				g["cost"] += rate * qty
				it["net_with_cost"] += net
				it["cost"] += rate * qty
			g["amount"] += net
			g["qty"] += qty
			it["item_name"] = r.get("item_name") or r["item_code"]
			it["item_group"] = grp
			it["amount"] += net
			it["qty"] += qty
		elif parent in prev_names:
			groups[grp]["prev_amount"] += net
			if rate > 0:
				prev_net_with_cost += net
				prev_cost += rate * qty

	margin_value = net_with_cost - cost
	prev_margin_value = prev_net_with_cost - prev_cost
	margin_pct = margin_value / net_with_cost * 100.0 if net_with_cost else 0.0
	prev_margin_pct = prev_margin_value / prev_net_with_cost * 100.0 if prev_net_with_cost else 0.0
	coverage_pct = net_with_cost / net_all * 100.0 if net_all else 0.0

	def _group_entry(name: str, v: dict) -> dict:
		# margin_pct is None when the group has no costed line (services)
		# so the UI shows «—» instead of a fake 100 %.
		m_pct = (v["net_with_cost"] - v["cost"]) / v["net_with_cost"] * 100.0 if v["net_with_cost"] else None
		return {
			"item_group": name,
			"amount": round(v["amount"], 2),
			"qty": round(v["qty"], 2),
			"prev_amount": round(v["prev_amount"], 2),
			"delta_pct": pct_delta(v["amount"], v["prev_amount"]),
			"share_pct": round(v["amount"] / net_all * 100.0, 1) if net_all else 0.0,
			"margin": round(v["net_with_cost"] - v["cost"], 2),
			"margin_pct": round(m_pct, 1) if m_pct is not None else None,
		}

	groups_sorted = sorted(groups.items(), key=lambda kv: kv[1]["amount"], reverse=True)
	by_group = []
	other = {"amount": 0.0, "qty": 0.0, "prev_amount": 0.0, "net_with_cost": 0.0, "cost": 0.0}
	for i, (name, v) in enumerate(groups_sorted):
		if i < TOP_GROUPS:
			by_group.append(_group_entry(name, v))
		else:
			for k in other:
				other[k] += v[k]
	if any(other.values()):
		by_group.append(_group_entry("Otros", other))

	top_items = [
		{
			"item_code": code,
			"item_name": v["item_name"],
			"item_group": v["item_group"],
			"amount": round(v["amount"], 2),
			"qty": round(v["qty"], 2),
		}
		for code, v in sorted(items.items(), key=lambda kv: kv[1]["amount"], reverse=True)[:TOP_ITEMS]
	]

	# Lines sold below cost — the explanation behind a weak or negative
	# margin (bad valuation on an item, a credit sale whose price was never
	# captured…). Worst first, capped.
	negatives = [
		{
			"item_code": code,
			"item_name": v["item_name"],
			"item_group": v["item_group"],
			"qty": round(v["qty"], 2),
			"net": round(v["net_with_cost"], 2),
			"cost": round(v["cost"], 2),
			"margin": round(v["net_with_cost"] - v["cost"], 2),
		}
		for code, v in items.items()
		if v["net_with_cost"] - v["cost"] < 0
	]
	negatives.sort(key=lambda x: x["margin"])
	negatives_total = round(sum(n["margin"] for n in negatives), 2)
	negatives = negatives[:TOP_ITEMS]

	return {
		"margin": {
			**_kpi(margin_value, prev_margin_value),
			"pct": round(margin_pct, 1),
			"prev_pct": round(prev_margin_pct, 1),
			"coverage_pct": round(coverage_pct, 1),
			"net_with_cost": round(net_with_cost, 2),
			"basis": "neto sin IVA · sólo líneas con costo · una venta a crédito cuenta lo que paga el proveedor",
			"negatives": negatives,
			"negatives_total": negatives_total,
		},
		"discount": {
			"value": round(discount, 2),
			"pct": round(discount / (net_all + discount) * 100.0, 1) if (net_all + discount) else 0.0,
		},
		"net_sales": round(net_all, 2),
		# The lines' own net, without the providers' part: what the tickets charged.
		"net_charged": round(net_charged, 2),
		"by_group": by_group,
		"top_items": top_items,
	}


def _provider_extra(rows: list[dict], share_of: dict[str, float]) -> dict[int, float]:
	"""{row index: net pesos the provider adds to that line}."""
	if not share_of:
		return {}
	by_parent: dict[str, list[int]] = defaultdict(list)
	for n, r in enumerate(rows):
		if r["parent"] in share_of:
			by_parent[r["parent"]].append(n)
	out: dict[int, float] = {}
	for parent, idx in by_parent.items():
		for n, value in zip(idx, spread(share_of[parent], [rows[n] for n in idx]), strict=True):
			if value:
				out[n] = value
	return out
