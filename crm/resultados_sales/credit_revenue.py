# Copyright (c) 2026, Doco México
# For license information, please see license.txt

"""What a provider-financed sale is worth to the shop (pure maths)."""

from __future__ import annotations


def _flt(value) -> float:
	try:
		return float(value or 0)
	except (TypeError, ValueError):
		return 0.0


def _cint(value) -> int:
	return int(_flt(value))


def provider_share(inv: dict) -> float | None:
	"""Pesos to add to the invoice total, 0 for a cash sale, or None when the sale is financed but its economics are unknown."""
	if not _cint(inv.get("is_financed")) or _cint(inv.get("is_return")):
		return 0.0
	if inv.get("credit_plan"):
		# The shop's own credit: the invoice already holds the whole credit price.
		return 0.0
	settlement = _flt(inv.get("expected_settlement"))
	financed = _flt(inv.get("financed_amount"))
	if financed > 0:
		return round(settlement - financed, 2)
	price = _flt(inv.get("customer_offered_price"))
	enganche = _flt(inv.get("enganche"))
	if settlement > 0 and price > enganche and (enganche > 0 or price > _flt(inv.get("grand_total")) + 0.5):
		return round(settlement, 2)
	return None


def spread(share: float, rows: list[dict]) -> list[float]:
	"""Split an invoice's provider share over its lines, net of tax."""
	out = [0.0] * len(rows)
	if not share or not rows:
		return out
	idx = [i for i, r in enumerate(rows) if _cint(r.get("mercado_financed"))]
	idx = idx or [i for i, r in enumerate(rows) if _flt(r.get("incoming_rate")) > 0] or list(range(len(rows)))
	weights = [max(_flt(rows[i].get("amount")), 0.0) for i in idx]
	total = sum(weights)
	if not total:
		weights, total = [1.0] * len(idx), float(len(idx))
	for i, w in zip(idx, weights, strict=True):
		gross = _flt(rows[i].get("amount"))
		net = _flt(rows[i].get("base_net_amount"))
		ratio = net / gross if gross > 0 and net > 0 else 1.0
		out[i] = share * w / total * ratio
	return out
