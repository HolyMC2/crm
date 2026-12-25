# Copyright (c) 2026, Doco México
# For license information, please see license.txt

"""Resultados — the manager's sales board engine (works with or without Mercado)."""

from __future__ import annotations

from collections import defaultdict
from datetime import timedelta

import frappe
from frappe.utils import add_days, add_years, date_diff, flt, get_first_day, get_last_day, getdate, nowdate

from crm.api import costs, money
from crm.resultados_sales import controls, data
from crm.resultados_sales import scope as sales_scope
from crm.resultados_sales.controls import in_window as _in
from crm.resultados_sales.controls import kpi as _kpi
from crm.resultados_sales.controls import pct_delta
from crm.resultados_sales.credit_revenue import provider_share
from crm.resultados_sales.items import TOP_GROUPS, TOP_ITEMS, aggregate_items

MAX_SPAN_DAYS = 366
UNATTRIBUTED = "—"
# Credit sales the board lists per window (Hoy and the card show the newest).
CREDIT_ROWS = 20

__all__ = [
	"TOP_GROUPS",
	"TOP_ITEMS",
	"aggregate_invoices",
	"aggregate_items",
	"attribute_shop",
	"board",
	"build_shop_maps",
	"comparison_period",
	"hhmm",
	"margin_visible",
	"pct_delta",
	"previous_period",
	"resolve_period",
	"strip_margin",
]

COMPARE_BASES = ("previous", "last_year", "none")
DEFAULT_COMPARE = "previous"
LAST_YEAR_WEEKDAY_ALIGNED = False


def resolve_period(date_from: str | None, date_to: str | None, today: str | None = None) -> dict:
	"""Normalise the requested window."""
	today_d = getdate(today or nowdate())
	d_to = getdate(date_to) if date_to else today_d
	d_from = getdate(date_from) if date_from else getdate(get_first_day(d_to))
	if d_from > d_to:
		d_from, d_to = d_to, d_from
	if date_diff(d_to, d_from) + 1 > MAX_SPAN_DAYS:
		d_from = getdate(add_days(d_to, -(MAX_SPAN_DAYS - 1)))
	days = date_diff(d_to, d_from) + 1
	last_elapsed = min(d_to, today_d)
	days_elapsed = max(1, date_diff(last_elapsed, d_from) + 1) if last_elapsed >= d_from else 1
	return {
		"from": str(d_from),
		"to": str(d_to),
		"days": days,
		"days_elapsed": days_elapsed,
		"month_days": getdate(get_last_day(d_to)).day,
		"same_month": (d_from.year, d_from.month) == (d_to.year, d_to.month),
	}


def normalise_basis(compare: str | None) -> str:
	"""Unknown values fall back to the default rather than throwing."""
	basis = (compare or DEFAULT_COMPARE).strip().lower()
	return basis if basis in COMPARE_BASES else DEFAULT_COMPARE


def comparison_period(period: dict, basis: str = DEFAULT_COMPARE) -> dict:
	"""The window every `prev` / `delta_pct` is measured against."""
	days = int(period["days"])
	if basis == "none":
		return {"from": None, "to": None, "days": days, "basis": "none"}

	if basis == "last_year":
		if LAST_YEAR_WEEKDAY_ALIGNED:
			c_from = getdate(add_days(getdate(period["from"]), -364))
			c_to = getdate(add_days(c_from, days - 1))
		else:
			c_from = getdate(add_years(getdate(period["from"]), -1))
			c_to = getdate(add_years(getdate(period["to"]), -1))
			if date_diff(c_to, c_from) + 1 != days:
				c_to = getdate(add_days(c_from, days - 1))
		return {"from": str(c_from), "to": str(c_to), "days": days, "basis": "last_year"}

	prev_to = getdate(add_days(getdate(period["from"]), -1))
	prev_from = getdate(add_days(prev_to, -(days - 1)))
	return {"from": str(prev_from), "to": str(prev_to), "days": days, "basis": "previous"}


def previous_period(period: dict) -> dict:
	"""Adjacent window of equal length. Thin alias over `comparison_period`."""
	return comparison_period(period, "previous")


def build_shop_maps(shop_rows: list[dict], profile_rows: list[dict]) -> dict:
	"""shop_rows: shops (name, shop_name, company, default_warehouse, optional warehouses)."""
	by_profile = {r["pos_profile"]: r["parent"] for r in profile_rows if r.get("pos_profile")}
	by_warehouse: dict[str, str] = {}
	company_shops: dict[str, list[str]] = defaultdict(list)
	for r in shop_rows:
		if r.get("default_warehouse"):
			by_warehouse[r["default_warehouse"]] = r["name"]
		for wh in r.get("warehouses") or ():
			if wh:
				by_warehouse.setdefault(wh, r["name"])
		if r.get("company"):
			company_shops[r["company"]].append(r["name"])
	by_company = {c: shops[0] for c, shops in company_shops.items() if len(shops) == 1}
	return {"profile": by_profile, "warehouse": by_warehouse, "company": by_company}


def attribute_shop(row: dict, maps: dict) -> str:
	"""Resolve the shop an invoice belongs to."""
	shop = maps["profile"].get(row.get("pos_profile") or "")
	if shop:
		return shop
	shop = maps["warehouse"].get(row.get("set_warehouse") or "")
	if shop:
		return shop
	return maps["company"].get(row.get("company") or "", UNATTRIBUTED)


def aggregate_invoices(
	rows: list[dict], period: dict, prev: dict, maps: dict, shop_filter: str | None = None
) -> dict:
	"""rows: invoices spanning BOTH windows."""
	cur = {"sales": 0.0, "charged": 0.0, "tickets": 0, "returns": 0.0, "returns_count": 0}
	pre = {"sales": 0.0, "charged": 0.0, "tickets": 0, "returns": 0.0, "returns_count": 0}
	credit = {"count": 0, "provider": 0.0, "prev_provider": 0.0, "unknown": 0, "unknown_invoiced": 0.0}
	credit_sales: list[dict] = []
	share_of: dict[str, float] = {}
	series: dict[str, dict] = {}
	series_prev: dict[str, dict] = {}
	by_shop: dict[str, dict] = defaultdict(lambda: {"sales": 0.0, "tickets": 0, "prev_sales": 0.0})
	by_cashier: dict[str, dict] = defaultdict(lambda: {"sales": 0.0, "tickets": 0, "returns_count": 0})
	by_hour = [{"hour": h, "sales": 0.0, "tickets": 0} for h in range(24)]
	by_weekday = [{"weekday": d, "sales": 0.0, "tickets": 0} for d in range(7)]
	by_hour_weekday = [[0.0] * 24 for _ in range(7)]
	current_names: set[str] = set()
	current_pos_names: set[str] = set()
	shop_of: dict[str, str] = {}
	owner_of: dict[str, str] = {}
	ticket_customers: list[str] = []

	for r in rows:
		d = str(r["posting_date"])
		shop = attribute_shop(r, maps)
		if shop_filter and shop != shop_filter:
			continue
		amount = flt(r.get("grand_total"))
		share = provider_share(r)
		if share:
			amount += share
			share_of[r["name"]] = share
		is_ret = bool(r.get("is_return"))
		owner = r.get("owner") or UNATTRIBUTED
		if _in(d, period):
			bucket = cur
			if r.get("doctype") == "POS Invoice":
				current_pos_names.add(r["name"])
			else:
				current_names.add(r["name"])
			if share is None:
				credit["unknown"] += 1
				credit["unknown_invoiced"] += flt(r.get("grand_total"))
			elif share:
				credit["count"] += 1
				credit["provider"] += share
			if r.get("is_financed") and not is_ret:
				credit_sales.append(_credit_sale(r, share))
			shop_of[r["name"]] = shop
			owner_of[r["name"]] = owner
			s = series.setdefault(d, {"date": d, "value": 0.0, "tickets": 0})
			s["value"] += amount
			bs = by_shop[shop]
			bs["sales"] += amount
			bc = by_cashier[owner]
			if is_ret:
				bc["returns_count"] += 1
			else:
				s["tickets"] += 1
				bs["tickets"] += 1
				bc["sales"] += amount
				bc["tickets"] += 1
				ticket_customers.append(r.get("customer") or "")
				hour = _hour_of(r.get("posting_time"))
				wd = getdate(d).weekday()
				by_hour[hour]["sales"] += amount
				by_hour[hour]["tickets"] += 1
				by_weekday[wd]["sales"] += amount
				by_weekday[wd]["tickets"] += 1
				by_hour_weekday[wd][hour] += amount
		elif _in(d, prev):
			bucket = pre
			if share:
				credit["prev_provider"] += share
			by_shop[shop]["prev_sales"] += amount
			ps = series_prev.setdefault(d, {"date": d, "value": 0.0, "tickets": 0})
			ps["value"] += amount
			if not is_ret:
				ps["tickets"] += 1
		else:
			continue
		bucket["sales"] += amount
		bucket["charged"] += flt(r.get("grand_total"))
		if is_ret:
			bucket["returns"] += -amount
			bucket["returns_count"] += 1
		else:
			bucket["tickets"] += 1

	days = int(period["days"])
	full_series = _fill_series(series, period["from"], days)
	prev_from = prev.get("from")
	full_prev = _fill_series(series_prev, prev_from, days) if prev_from else None

	days_elapsed = int(period.get("days_elapsed") or days)
	prev_days = int(prev["days"])
	avg_ticket = cur["sales"] / cur["tickets"] if cur["tickets"] else 0.0
	prev_avg_ticket = pre["sales"] / pre["tickets"] if pre["tickets"] else 0.0

	total_sales = cur["sales"] or 0.0
	shops_out = []
	for shop, v in by_shop.items():
		if not v["sales"] and not v["tickets"] and not v["prev_sales"]:
			continue
		shops_out.append(
			{
				"shop": shop,
				"sales": round(v["sales"], 2),
				"tickets": v["tickets"],
				"avg_ticket": round(v["sales"] / v["tickets"], 2) if v["tickets"] else 0.0,
				"prev_sales": round(v["prev_sales"], 2),
				"delta_pct": pct_delta(v["sales"], v["prev_sales"]),
				"share_pct": round(v["sales"] / total_sales * 100.0, 1) if total_sales else 0.0,
			}
		)
	shops_out.sort(key=lambda x: x["sales"], reverse=True)

	cashiers_out = [
		{
			"user": u,
			"sales": round(v["sales"], 2),
			"tickets": v["tickets"],
			"avg_ticket": round(v["sales"] / v["tickets"], 2) if v["tickets"] else 0.0,
			"returns_count": v["returns_count"],
		}
		for u, v in by_cashier.items()
	]
	cashiers_out.sort(key=lambda x: x["sales"], reverse=True)

	return {
		"kpis": {
			"sales": _kpi(cur["sales"], pre["sales"]),
			"tickets": _kpi(cur["tickets"], pre["tickets"]),
			"avg_ticket": _kpi(avg_ticket, prev_avg_ticket),
			"daily_avg": _kpi(cur["sales"] / days_elapsed, pre["sales"] / prev_days if prev_days else 0.0),
			"returns": _kpi(
				cur["returns"], pre["returns"], count=cur["returns_count"], prev_count=pre["returns_count"]
			),
			"charged": _kpi(cur["charged"], pre["charged"]),
			"credit": {
				"count": credit["count"],
				"provider": round(credit["provider"], 2),
				"prev_provider": round(credit["prev_provider"], 2),
				"unknown": credit["unknown"],
				"unknown_invoiced": round(credit["unknown_invoiced"], 2),
				"sales": len(credit_sales),
				"charged": round(sum(c["charged"] for c in credit_sales), 2),
				"rows": sorted(credit_sales, key=lambda c: (c["date"], c["time"], c["name"]), reverse=True)[
					:CREDIT_ROWS
				],
			},
		},
		"series": full_series,
		"series_prev": full_prev,
		"by_shop": shops_out,
		"by_cashier": cashiers_out,
		"by_hour": [{**h, "sales": round(h["sales"], 2)} for h in by_hour],
		"by_weekday": [{**w, "sales": round(w["sales"], 2)} for w in by_weekday],
		"by_hour_weekday": [[round(v, 2) for v in row] for row in by_hour_weekday],
		"current_names": current_names,
		"current_pos_names": current_pos_names,
		"shop_of": shop_of,
		"owner_of": owner_of,
		"ticket_customers": ticket_customers,
		"share_of": share_of,
	}


def _credit_sale(r: dict, share: float | None) -> dict:
	"""One provider-financed ticket of the window."""
	return {
		"name": r["name"],
		"date": str(r["posting_date"]),
		"time": hhmm(r.get("posting_time")),
		"customer": r.get("customer_name") or r.get("customer") or "",
		"provider": r.get("credit_provider") or "",
		"charged": round(flt(r.get("grand_total")), 2),
		"price": round(flt(r.get("customer_offered_price")), 2),
		"pays": None if share is None else round(share, 2),
	}


def _fill_series(buckets: dict[str, dict], start: str, days: int) -> list[dict]:
	"""Dense day list so charts see every day of the window, zeros included."""
	out: list[dict] = []
	day = getdate(start)
	for _ in range(days):
		k = str(day)
		entry = buckets.get(k) or {"value": 0.0, "tickets": 0}
		out.append({"date": k, "value": round(entry["value"], 2), "tickets": entry["tickets"]})
		day += timedelta(days=1)
	return out


def hhmm(value) -> str:
	"""A posting time (timedelta or «16:23:05.123») as «16:23»."""
	if value is None or value == "":
		return ""
	if hasattr(value, "total_seconds"):
		minutes = int(value.total_seconds()) // 60
		return f"{minutes // 60:02d}:{minutes % 60:02d}"
	hours, _sep, rest = str(value).partition(":")
	return f"{int(hours):02d}:{rest[:2]}" if hours.isdigit() and len(rest) >= 2 else ""


def _hour_of(posting_time) -> int:
	if posting_time is None:
		return 0
	if hasattr(posting_time, "seconds"):  # timedelta from MariaDB TIME
		return int(posting_time.seconds // 3600) % 24
	if hasattr(posting_time, "hour"):
		return int(posting_time.hour)
	try:
		return int(str(posting_time).split(":")[0]) % 24
	except (ValueError, IndexError):
		return 0


def _mercado_can_see_margins(user: str) -> bool:
	"""Soft runtime check for Mercado's administration/permlevel margin grant when installed."""
	if not sales_scope.mercado_installed():
		return False
	try:
		return bool(frappe.get_attr("mercado.services.financing_service.can_see_margins")(user))
	except Exception:
		return False


def margin_visible(user: str | None = None) -> bool:
	"""Who sees margin (cost, margin $ and %, lines below cost):
	- Denied whenever `muelle_money_hidden` or `muelle_cost_hidden` hides money/cost for this user.
	- Allowed for Administrator, Mercado's margin permlevel grant (when installed), or ERPNext's
	  Gross Profit report roles.
	"""
	user = user or frappe.session.user
	if not user or user == "Guest":
		return False
	if money.hidden(user) or costs.hidden(user):
		return False
	if user == "Administrator" or _mercado_can_see_margins(user):
		return True
	if not frappe.db.exists("Report", "Gross Profit"):
		return False
	report = frappe.get_cached_doc("Report", "Gross Profit")
	if user == frappe.session.user:
		return bool(report.is_permitted())
	if getattr(report, "disabled", 0):
		return False
	report_roles = {r.role for r in (report.get("roles") or []) if getattr(r, "role", None)}
	return bool(report_roles and (set(frappe.get_roles(user) or ()) & report_roles))


def strip_margin(out: dict) -> dict:
	"""Remove every margin figure from a board payload, keys included."""
	out["kpis"].pop("margin", None)
	credit = out["kpis"].get("credit", {})
	credit.pop("provider", None)
	credit.pop("prev_provider", None)
	for row in credit.get("rows") or []:
		row.pop("pays", None)
	for group in out.get("by_group") or []:
		group.pop("margin", None)
		group.pop("margin_pct", None)
	out["margin_visible"] = False
	return out


def _window_rows(
	fetch,
	companies: list[str],
	period: dict,
	prev: dict,
	*,
	shops: list[str] | None,
	shop_rows: list[dict] | None,
	user: str | None,
):
	"""Read current and comparison windows in one query when they are contiguous."""
	prev_from, prev_to = prev.get("from"), prev.get("to")
	if prev_from and prev_to and str(add_days(prev_to, 1)) == period["from"]:
		return fetch(companies, prev_from, period["to"], shops=shops, shop_rows=shop_rows, user=user)
	rows = fetch(companies, period["from"], period["to"], shops=shops, shop_rows=shop_rows, user=user)
	if prev_from and prev_to:
		rows += fetch(companies, prev_from, prev_to, shops=shops, shop_rows=shop_rows, user=user)
	return rows


def board(
	user: str,
	date_from: str | None = None,
	date_to: str | None = None,
	shop: str | None = None,
	compare: str | None = DEFAULT_COMPARE,
	*,
	company: str | None = None,
	all_shops: bool = False,
	include_margin: bool | None = None,
	lite: bool = False,
	shop_rows: list[dict] | None = None,
) -> dict:
	"""Everything the Resultados sales cards render, in ONE pass. With `lite=True`, compute only the sales/credit/cancelled KPIs."""
	if not all_shops:
		shop = shop or sales_scope.session_shop(user)
	period = resolve_period(date_from, date_to)
	basis = normalise_basis(compare)
	prev = comparison_period(period, basis)

	if shop_rows is None:
		shop_rows = data.scoped_shops(user, shop, company)
	shop_names = [r["name"] for r in shop_rows]
	companies = sorted({r["company"] for r in shop_rows if r.get("company")})
	profiles = data.profile_rows(shop_rows)
	maps = build_shop_maps(shop_rows, profiles)
	scope = ([shop] if shop else shop_names) if all_shops else None

	invoices = _window_rows(
		data.invoice_rows, companies, period, prev, shops=scope, shop_rows=shop_rows, user=user
	)
	agg = aggregate_invoices(invoices, period, prev, maps, shop_filter=shop or None)
	all_current = agg["current_names"] | agg["current_pos_names"]

	if lite:
		item_rows = data.item_rows(sorted(agg["current_names"]), pos_names=sorted(agg["current_pos_names"]))
		items = aggregate_items(item_rows, all_current, set(), agg["share_of"])
		kpis = dict(agg["kpis"])
		kpis["net_sales"] = items["net_sales"]
		kpis["charged"]["net"] = items["net_charged"]
		cancelled_rows = data.cancelled_rows(
			companies, period["from"], period["to"], shops=scope, shop_rows=shop_rows, user=user
		)
		cancelled = controls.aggregate_cancelled(
			cancelled_rows,
			period,
			{"from": None, "to": None, "days": prev["days"]},
			lambda r: attribute_shop(r, maps),
			shop_filter=shop or None,
		)
		cancelled.pop("by_owner", None)
		kpis["cancelled"] = cancelled
		out = {
			"period": {
				**period,
				"compare": basis,
				"compare_from": prev.get("from"),
				"compare_to": prev.get("to"),
			},
			"kpis": kpis,
			"series": agg["series"],
			"series_prev": agg["series_prev"],
			"generated_at": frappe.utils.now(),
			"margin_visible": True,
		}
		if include_margin is None:
			include_margin = margin_visible(user)
		return out if include_margin else strip_margin(out)

	prev_names = {
		r["name"]
		for r in invoices
		if r.get("doctype") != "POS Invoice"
		and _in(str(r["posting_date"]), prev)
		and (not shop or attribute_shop(r, maps) == shop)
	}
	prev_pos_names = {
		r["name"]
		for r in invoices
		if r.get("doctype") == "POS Invoice"
		and _in(str(r["posting_date"]), prev)
		and (not shop or attribute_shop(r, maps) == shop)
	}
	all_prev = prev_names | prev_pos_names
	item_rows = data.item_rows(
		sorted(agg["current_names"] | prev_names),
		pos_names=sorted(agg["current_pos_names"] | prev_pos_names),
	)
	items = aggregate_items(item_rows, all_current, all_prev, agg["share_of"])

	kpis = dict(agg["kpis"])
	kpis["margin"] = items["margin"]
	kpis["discount"] = items["discount"]
	kpis["net_sales"] = items["net_sales"]
	kpis["charged"]["net"] = items["net_charged"]
	kpis["ar"] = data.ar_snapshot(companies, shops=scope, shop_rows=shop_rows, user=user)
	kpis.update(_controls(period, prev, agg, item_rows, shop_rows, profiles, maps, shop, scope, user=user))

	names = data.user_names([c["user"] for c in agg["by_cashier"] if c["user"] != UNATTRIBUTED])
	shop_labels = {r["name"]: (r["shop_name"] or r["name"]) for r in shop_rows}
	for c in agg["by_cashier"]:
		c["full_name"] = names.get(c["user"], c["user"])
	for s in agg["by_shop"]:
		s["shop_name"] = shop_labels.get(s["shop"], "Sin tienda" if s["shop"] == UNATTRIBUTED else s["shop"])

	out = {
		"period": {
			**period,
			"compare": basis,
			"compare_from": prev.get("from"),
			"compare_to": prev.get("to"),
		},
		"filters": {
			"shop": shop or None,
			"shops": [{"name": r["name"], "shop_name": r["shop_name"] or r["name"]} for r in shop_rows],
		},
		"kpis": kpis,
		"series": agg["series"],
		"series_prev": agg["series_prev"],
		"by_shop": agg["by_shop"],
		"by_group": items["by_group"],
		"top_items": items["top_items"],
		"by_cashier": agg["by_cashier"],
		"by_hour": agg["by_hour"],
		"by_weekday": agg["by_weekday"],
		"by_hour_weekday": agg["by_hour_weekday"],
		"by_payment": agg["by_payment"],
		"generated_at": frappe.utils.now(),
		"margin_visible": True,
	}
	if include_margin is None:
		include_margin = margin_visible(user)
	return out if include_margin else strip_margin(out)


def _controls(
	period, prev, agg, item_rows, shop_rows, profiles, maps, shop, scope=None, *, user=None
) -> dict:
	"""Fetch what the derived controls need and hand it to the pure maths in `controls`."""
	companies = sorted({r["company"] for r in shop_rows if r.get("company")})
	scoped_profiles = sorted(
		{p["pos_profile"] for p in profiles if p.get("pos_profile") and (not shop or p.get("parent") == shop)}
	)
	current = sorted(agg["current_names"])
	current_pos = sorted(agg["current_pos_names"])
	all_current = agg["current_names"] | agg["current_pos_names"]

	agg["by_payment"] = controls.aggregate_payments(
		data.payment_rows(current, pos_names=current_pos), all_current
	)

	cancelled_rows = _window_rows(
		data.cancelled_rows, companies, period, prev, shops=scope, shop_rows=shop_rows, user=user
	)
	cancelled = controls.aggregate_cancelled(
		cancelled_rows, period, prev, lambda r: attribute_shop(r, maps), shop_filter=shop or None
	)
	by_owner = cancelled.pop("by_owner")

	closings = data.closing_shift_rows(scoped_profiles, period["from"], period["to"])
	flagged = data.flagged_cash_counts(scoped_profiles, period["from"], period["to"])

	walkin = data.profile_customers(scoped_profiles)
	named = {c for c in agg["ticket_customers"] if c and c not in walkin}
	customers = controls.aggregate_customers(
		agg["ticket_customers"], walkin, data.customers_created(sorted(named), period["from"], period["to"])
	)

	extras = controls.cashier_extras(item_rows, agg["owner_of"], by_owner)
	for c in agg["by_cashier"]:
		c.update(extras.get(c["user"]) or {"discount": 0.0, "discount_pct": 0.0, "cancelled_count": 0})

	targets = {
		r["name"]: flt(r.get("monthly_sales_target")) for r in shop_rows if not shop or r["name"] == shop
	}
	return {
		"cancelled": cancelled,
		"cash": controls.aggregate_cash(closings, flagged),
		"customers": customers,
		"target": controls.build_target(period, agg["kpis"]["sales"]["value"], targets),
	}
