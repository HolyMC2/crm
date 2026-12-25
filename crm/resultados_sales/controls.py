# Copyright (c) 2026, Doco México
# For license information, please see license.txt

"""Resultados — derived controls (pure maths, no database)."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Callable

from frappe.utils import flt, get_last_day, getdate, nowdate

# A closing whose net difference stays inside this band is balanced —
# below it every rounding cent would raise a false alarm.
CASH_DIFF_TOLERANCE = 1.00

UNKNOWN = "—"


def in_window(d: str, window: dict) -> bool:
	"""True when the ISO date string falls inside a window."""
	lo, hi = window.get("from"), window.get("to")
	if not lo or not hi:
		return False
	return lo <= d <= hi


def line_discount(row: dict) -> float:
	"""Total discount granted on ONE invoice line."""
	per_unit = flt(row.get("discount_amount")) * flt(row.get("qty"))
	return per_unit + flt(row.get("distributed_discount_amount"))


def pct_delta(cur: float, prev: float) -> float | None:
	"""Percent change vs the comparison window; None when there is no baseline (prev == 0) so the UI shows «—» instead of ±∞."""
	if not prev:
		return None
	return round((flt(cur) - flt(prev)) / abs(flt(prev)) * 100.0, 1)


def kpi(cur: float, prev: float, **extra) -> dict:
	"""The board's KPI triplet: current value, comparison value, delta."""
	out = {"value": round(flt(cur), 2), "prev": round(flt(prev), 2), "delta_pct": pct_delta(cur, prev)}
	out.update(extra)
	return out


def aggregate_payments(rows: list[dict], current_names: set[str]) -> list[dict]:
	"""rows: `Sales Invoice Payment` child rows (parent, mode_of_payment, amount) belonging to the current-window invoices."""
	acc: dict[str, dict] = defaultdict(lambda: {"amount": 0.0, "parents": set()})
	for r in rows:
		parent = r.get("parent")
		if parent not in current_names:
			continue
		entry = acc[r.get("mode_of_payment") or UNKNOWN]
		entry["amount"] += flt(r.get("amount"))
		entry["parents"].add(parent)

	total = sum(v["amount"] for v in acc.values())
	out = [
		{
			"mode": mode,
			"amount": round(v["amount"], 2),
			"tickets": len(v["parents"]),
			"share_pct": round(v["amount"] / total * 100.0, 1) if total else 0.0,
		}
		for mode, v in acc.items()
	]
	out.sort(key=lambda x: x["amount"], reverse=True)
	return out


def aggregate_cancelled(
	rows: list[dict],
	period: dict,
	prev: dict,
	shop_of: Callable[[dict], str],
	shop_filter: str | None = None,
) -> dict:
	"""rows: cancelled (docstatus=2) invoices spanning both windows."""
	count = 0
	value = 0.0
	prev_count = 0
	by_owner: dict[str, int] = defaultdict(int)
	for r in rows:
		if shop_filter and shop_of(r) != shop_filter:
			continue
		d = str(r["posting_date"])
		if in_window(d, period):
			count += 1
			value += flt(r.get("grand_total"))
			by_owner[r.get("owner") or UNKNOWN] += 1
		elif in_window(d, prev):
			prev_count += 1
	return {
		"count": count,
		"value": round(value, 2),
		"prev_count": prev_count,
		"by_owner": dict(by_owner),
	}


def aggregate_cash(closings: list[dict], flagged: int = 0) -> dict:
	"""closings: one row per POS Closing Shift in the window carrying its own `difference` summed over every mode of payment."""
	difference = 0.0
	off_count = 0
	for c in closings:
		diff = flt(c.get("difference"))
		difference += diff
		if abs(diff) > CASH_DIFF_TOLERANCE:
			off_count += 1
	return {
		"closings": len(closings),
		"difference": round(difference, 2),
		"off_count": off_count,
		"flagged": int(flagged or 0),
	}


def aggregate_customers(
	ticket_customers: list[str],
	walkin_customers: set[str],
	new_customers: set[str],
) -> dict:
	"""ticket_customers: the `customer` of every non-return ticket in the window (one entry per ticket, repeats intended)."""
	named_tickets = 0
	walkin_tickets = 0
	named: set[str] = set()
	for cust in ticket_customers:
		if not cust or cust in walkin_customers:
			walkin_tickets += 1
			continue
		named_tickets += 1
		named.add(cust)
	new = len(named & new_customers)
	return {
		"named_tickets": named_tickets,
		"walkin_tickets": walkin_tickets,
		"new_customers": new,
		"returning_customers": len(named) - new,
	}


def project_month_end(sales: float, days_elapsed: int, month_days: int) -> float:
	"""Linear run-rate projection of the calendar month's gross sales."""
	elapsed = max(1, int(days_elapsed or 0))
	return round(flt(sales) / elapsed * int(month_days or 0), 2)


def build_target(
	period: dict,
	sales: float,
	shop_targets: dict[str, float],
	today: str | None = None,
) -> dict | None:
	"""Monthly goal progress."""
	if not period.get("same_month"):
		return None
	target = round(sum(flt(v) for v in shop_targets.values()), 2)
	if target <= 0:
		return None

	today_d = getdate(today or nowdate())
	d_to = getdate(period["to"])
	month_days = int(period.get("month_days") or get_last_day(d_to).day)
	# Days still to sell only exist while the month is the running one.
	in_current_month = (d_to.year, d_to.month) == (today_d.year, today_d.month)
	days_left = max(0, month_days - min(d_to, today_d).day) if in_current_month else 0
	projected = project_month_end(sales, period.get("days_elapsed") or 1, month_days)
	remaining = max(0.0, target - flt(sales))
	return {
		"target": target,
		"sales": round(flt(sales), 2),
		"attained_pct": round(flt(sales) / target * 100.0, 1),
		"projected": projected,
		"projected_pct": round(projected / target * 100.0, 1),
		"needed_per_day": round(remaining / days_left, 2) if days_left > 0 else None,
		"days_left": days_left,
		"shops_with_target": sum(1 for v in shop_targets.values() if flt(v) > 0),
		"shops_total": len(shop_targets),
	}


def cashier_extras(
	item_rows: list[dict],
	owner_of: dict[str, str],
	cancelled_by_owner: dict[str, int],
) -> dict[str, dict]:
	"""Per-cashier discount granted and its share of the would-be gross, plus the documents they cancelled."""
	acc: dict[str, dict] = defaultdict(lambda: {"discount": 0.0, "net": 0.0})
	for r in item_rows:
		parent = r.get("parent")
		owner = owner_of.get(parent) if parent else None
		if not owner:
			continue
		entry = acc[owner]
		entry["discount"] += line_discount(r)
		entry["net"] += flt(r.get("base_net_amount"))

	out: dict[str, dict] = {}
	for owner in set(acc) | set(cancelled_by_owner):
		entry = acc.get(owner) or {"discount": 0.0, "net": 0.0}
		gross = entry["net"] + entry["discount"]
		out[owner] = {
			"discount": round(entry["discount"], 2),
			"discount_pct": round(entry["discount"] / gross * 100.0, 1) if gross else 0.0,
			"cancelled_count": int(cancelled_by_owner.get(owner, 0)),
		}
	return out
