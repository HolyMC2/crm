# Copyright (c) 2026, Doco México
# For license information, please see license.txt

"""One ticket's cost and profit, on the Resultados board's basis (pure maths)."""

from __future__ import annotations

from crm.resultados_sales.credit_revenue import _flt, provider_share, spread


def ticket_margin(rows: list[dict], inv: dict) -> dict:
	"""`rows`: the ticket's lines in their order (qty, amount, base_net_amount, incoming_rate, mercado_financed); `inv`: its header (is_return, is_financed, grand_total and the financing fields)."""
	share = provider_share(inv)
	extra = spread(share, rows) if share else [0.0] * len(rows)
	net_all = 0.0
	net_with_cost = 0.0
	cost = 0.0
	lines = []
	for row, added in zip(rows, extra, strict=True):
		net = _flt(row.get("base_net_amount")) + added
		rate = _flt(row.get("incoming_rate"))
		net_all += net
		if rate > 0:
			line_cost = rate * _flt(row.get("qty"))
			net_with_cost += net
			cost += line_cost
			lines.append({"cost": round(line_cost, 2), "margin": round(net - line_cost, 2)})
		else:
			lines.append({"cost": None, "margin": None})
	margin = net_with_cost - cost
	return {
		"net": round(net_all, 2),
		"cost": round(cost, 2),
		"margin": round(margin, 2),
		"margin_pct": round(margin / net_with_cost * 100.0, 1) if net_with_cost else None,
		"coverage_pct": round(net_with_cost / net_all * 100.0, 1) if net_all else 0.0,
		"uncosted": sum(1 for line in lines if line["cost"] is None),
		"provider": round(share, 2) if share else 0.0,
		"credit_unknown": share is None,
		"lines": lines,
	}
