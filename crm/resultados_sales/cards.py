# Copyright (c) 2026, Doco México
# For license information, please see license.txt

"""Sales cards, scope, documents, and cache generation for Resultados (`/crm/resultados`)."""

from __future__ import annotations

from datetime import timedelta
from importlib.util import find_spec
from urllib.parse import quote, urlencode

import frappe
from frappe import _
from frappe.utils import flt, get_first_day, getdate, nowdate

from crm.api import money
from crm.resultados_sales import controls, data, document_view, service
from crm.resultados_sales import documents as lens
from crm.resultados_sales import scope as sales_scope
from crm.resultados_sales.ticket_margin import ticket_margin

# Short card words («Sales», «Cash», «New»…) are translated in this context only:
# a bare one-word msgid in es.po would override every app.
CTX = "Resultados"

PERIODOS = ("hoy", "ayer", "semana", "mes", "mes_anterior", "rango")
COMPARAS = {"anterior": "previous", "anio": "last_year", "no": "none"}
TIPOS = {
	"ventas": "sales",
	"canceladas": "cancelled",
	"devoluciones": "returns",
	"cierres": "closings",
	"clientes": "customers",
	"credito": "credit",
}
MANAGER_ROLES = frozenset({"Sales Manager", "Accounts User", "Accounts Manager", "System Manager"})
LENS = "/crm/resultados/documentos"
NEGATIVES_SHOWN = 5
PRODUCT_ACTIONS = frozenset({"precio", "editar", "conteo"})

# Shared Redis counter across crm, doco (tiendas_ajustes) and taller (reparaciones).
GEN_KEY = "resultados:gen"

MARGIN_LINE_FIELDS = ("qty", "amount", "base_net_amount", "incoming_rate", "mercado_financed")
MARGIN_HEAD_FIELDS = (
	"is_return",
	"is_financed",
	"grand_total",
	"expected_settlement",
	"financed_amount",
	"customer_offered_price",
	"enganche",
	"credit_plan",
)


def _productos_available() -> bool:
	installed = set(frappe.get_installed_apps() or ())
	if "doco" not in installed:
		return False
	try:
		return find_spec("doco.workspaces.products") is not None
	except (ImportError, ValueError):
		return False


def product_url(item_code: str | None = None, accion: str | None = None, **params) -> str:
	"""Productos record URL when doco is installed; Desk Item form otherwise."""
	query = {k: v for k, v in params.items() if v}
	if accion in PRODUCT_ACTIONS:
		query = {"accion": accion, **query}
	if not _productos_available():
		return f"/app/item/{quote(item_code, safe='')}" if item_code else "/app/item"
	path = f"/crm/productos/{quote(item_code, safe='')}" if item_code else "/crm/productos"
	return path + ("?" + urlencode(query) if query else "")


def create_shop_url() -> str:
	"""Where an administrator creates a shop or company."""
	installed = set(frappe.get_installed_apps() or ())
	if "doco" in installed:
		return "/crm/tiendas?crear=1"
	if "mercado" in installed and frappe.db.exists("DocType", "Mercado Shop"):
		return "/desk/mercado-shop/new-mercado-shop-1"
	return "/app/company"


def goal_setup_url() -> str:
	"""Where a manager sets the monthly sales goal."""
	installed = set(frappe.get_installed_apps() or ())
	if "doco" in installed:
		return "/crm/tiendas"
	if "mercado" in installed and frappe.db.exists("DocType", "Mercado Shop"):
		return "/app/mercado-shop"
	return "/app/company"


def window(
	periodo: str | None, today: str | None = None, desde: str | None = None, hasta: str | None = None
) -> tuple[str, str]:
	"""Hoy is the site's today, Ayer the day before, Semana Monday to today, Mes the month to date, Mes anterior the whole previous calendar month and Rango `desde`..`hasta`."""
	day = getdate(today or nowdate())
	if periodo == "hoy":
		return str(day), str(day)
	if periodo == "ayer":
		start = day - timedelta(days=1)
		return str(start), str(start)
	if periodo == "semana":
		return str(day - timedelta(days=day.weekday())), str(day)
	if periodo == "mes_anterior":
		end = getdate(get_first_day(day)) - timedelta(days=1)
		return str(getdate(get_first_day(end))), str(end)
	if periodo == "rango" and desde and hasta:
		start, end = sorted((getdate(desde), getdate(hasta)))
		return str(start), str(end)
	return str(getdate(get_first_day(day))), str(day)


def board_args(ctx: dict, today: str | None = None) -> dict:
	"""Normalised sales board arguments for a Resultados query; unknown values fall back to Mes vs."""
	periodo = ctx.get("periodo") if ctx.get("periodo") in PERIODOS else "mes"
	try:
		date_from, date_to = window(periodo, today, ctx.get("desde"), ctx.get("hasta"))
	except Exception:
		date_from, date_to = window("mes", today)
	return {
		"date_from": date_from,
		"date_to": date_to,
		"compare": COMPARAS.get(ctx.get("compara") or "", "previous"),
		"shop": ctx.get("tienda") or None,
		"company": ctx.get("empresa") or None,
	}


def lens_query(ctx: dict, tipo: str) -> dict:
	"""The Resultados query a drill carries, so the lens shows the same window."""
	query = {"tipo": tipo}
	keys = ("periodo", "compara", "empresa", "tienda")
	if ctx.get("periodo") == "rango":
		keys += ("desde", "hasta")
	for key in keys:
		if ctx.get(key):
			query[key] = ctx[key]
	return query


def _memo_for(user: str) -> dict | None:
	"""Return the current request's board memo if it matches `user` and `generation()`."""
	memo = getattr(frappe.local, "_resultados_cards", None)
	if isinstance(memo, dict) and memo.get("user") == user and memo.get("gen") == generation():
		return memo
	return None


def _shops_reason(user: str) -> str | None:
	memo = _memo_for(user)
	if memo is not None and "shops_reason" in memo:
		return memo["shops_reason"]
	return sales_scope.user_has_no_shops_reason(user)


def _sales_role_reason(user: str) -> str | None:
	"""Why this user's roles do not read the sales results, or None."""
	if money.hidden(user):
		return money.reason()
	if not frappe.has_permission("Sales Invoice", "read", user=user):
		return _("Ask your manager for permission to read sales invoices.")
	if user != "Administrator" and not set(frappe.get_roles(user)) & MANAGER_ROLES:
		return _("Sales results are for sales and accounting managers. Ask your manager for access.")
	return None


def sales_reason(user: str) -> str | None:
	"""Why this user may not read the sales results, or None."""
	memo = _memo_for(user)
	if memo is not None and "sales_reason" in memo:
		return memo["sales_reason"]
	return _sales_role_reason(user) or _shops_reason(user)


def _cash_role_reason(user: str) -> str | bool | None:
	"""`cash_reason` before the shops: what the site and this user's roles allow."""
	if money.hidden(user):
		return money.reason()
	if not frappe.db.exists("DocType", "POS Closing Shift"):
		return False
	if not frappe.has_permission("POS Closing Shift", "read", user=user):
		return _("Ask your manager for permission to read cash closings.")
	if user != "Administrator":
		perms = frappe.permissions.get_role_permissions(frappe.get_meta("POS Closing Shift"), user=user)
		if (perms.get("if_owner") or {}).get("read"):
			return False
	return None


def cash_reason(user: str) -> str | bool | None:
	"""False when the card does not apply; a reason when it is refused; None when readable."""
	refused = _cash_role_reason(user)
	return _shops_reason(user) if refused is None else refused


def margin_reason(user: str) -> str | None:
	memo = _memo_for(user)
	visible = (
		memo["margin_visible"]
		if (memo is not None and "margin_visible" in memo)
		else service.margin_visible(user)
	)
	if not visible:
		return _(
			"Margin shows cost, so only accounting sees it (the Gross Profit report). "
			"Ask your manager for that access if you need it."
		)
	return None


def _board(ctx: dict, *, lite: bool = False) -> dict:
	"""One sales board per request for every card of the same query."""
	user = ctx.get("user") or frappe.session.user
	args = board_args(ctx)
	gen = generation()
	memo = getattr(frappe.local, "_resultados_cards", None)
	include_margin = (
		memo["margin_visible"]
		if isinstance(memo, dict)
		and memo.get("user") == user
		and memo.get("gen") == gen
		and "margin_visible" in memo
		else service.margin_visible(user)
	)
	key = (user, tuple(sorted(args.items())), include_margin, gen)
	if memo is None or memo.get("key") != key or (not lite and memo.get("lite")):
		shop_rows = data.scoped_shops(user, args["shop"], args["company"])
		built = service.board(
			user,
			all_shops=True,
			include_margin=include_margin,
			lite=lite,
			shop_rows=shop_rows,
			**args,
		)
		memo = frappe.local._resultados_cards = {
			"key": key,
			"user": user,
			"gen": gen,
			"lite": lite,
			"board": built,
			"margin_visible": include_margin,
			"sales_reason": None,
			"shops_reason": None,
			**({"all_shops_rows": shop_rows} if not args["shop"] and not args["company"] else {}),
		}
	return memo["board"]


def _currency_symbol() -> str:
	memo = getattr(frappe.local, "_resultados_cards", None)
	if isinstance(memo, dict) and "currency_symbol" in memo:
		return memo["currency_symbol"]
	currency = frappe.defaults.get_global_default("currency") or "MXN"
	symbol = frappe.db.get_value("Currency", currency, "symbol", cache=True) or "$"
	if isinstance(memo, dict):
		memo["currency_symbol"] = symbol
	return symbol


def _money(value: float) -> str:
	"""«$1,350.00», as the shell writes money: no space after the symbol."""
	symbol = _currency_symbol()
	amount = flt(value, 2)
	return f"{'-' if amount < 0 else ''}{symbol}{abs(amount):,.2f}"


def _period(b: dict) -> dict:
	p = b["period"]
	return {
		"from": p["from"],
		"to": p["to"],
		"compare": p["compare"],
		"compare_from": p.get("compare_from"),
		"compare_to": p.get("compare_to"),
	}


def _blocked(key: str, reason: str) -> dict:
	return {"key": key, "blocked_reason": reason}


def _spark(b: dict, field: str) -> dict | None:
	"""The day-by-day line under a headline number, with the comparison's."""
	series = b.get("series") or []
	if len(series) < 2:
		return None
	prev = b.get("series_prev") or None
	return {
		"values": [row.get(field) or 0 for row in series],
		"prev": [row.get(field) or 0 for row in prev] if prev else None,
	}


def _avg_ticket_spark(b: dict) -> dict | None:
	"""The average ticket day by day (days without tickets draw as zero)."""

	def per_day(rows):
		return [round((r.get("value") or 0) / r["tickets"], 2) if r.get("tickets") else 0 for r in rows]

	series = b.get("series") or []
	if len(series) < 2:
		return None
	prev = b.get("series_prev") or None
	return {"values": per_day(series), "prev": per_day(prev) if prev else None}


def _sales_gate(key: str, ctx: dict) -> tuple[dict | None, bool]:
	"""(answer, done): a reason or the check-mode answer ends the card."""
	user = ctx.get("user") or frappe.session.user
	reason = sales_reason(user)
	if reason:
		return _blocked(key, reason), True
	if ctx.get("check"):
		return {"key": key}, True
	return None, False


def _no_sales(key: str, label: str, b: dict, size: str = "wide") -> dict:
	"""A chart with nothing to draw says so; never an empty axis."""
	return {
		"key": key,
		"label": label,
		"size": size,
		"value": None,
		"note": _("No sales in this period. Pick another period or shop."),
		"period": _period(b),
	}


def _drill_sales(ctx: dict, label: str | None = None) -> dict:
	return {"label": label or _("See sales"), "path": LENS, "query": lens_query(ctx, "ventas")}


def ventas(ctx: dict) -> dict | None:
	user = ctx.get("user") or frappe.session.user
	reason = sales_reason(user)
	if reason or ctx.get("check"):
		return _blocked("ventas", reason) if reason else {"key": "ventas"}
	b = _board(ctx, lite=bool(ctx.get("single_card")))
	k = b["kpis"]
	cancelled, returns = k["cancelled"], k["returns"]
	attention = None
	if cancelled["count"]:
		attention = {
			"label": _("{0} cancelled · {1}").format(cancelled["count"], _money(cancelled["value"])),
			"drill": {"path": LENS, "query": lens_query(ctx, "canceladas")},
		}
	elif returns["count"]:
		attention = {
			"label": _("{0} returns · {1}").format(returns["count"], _money(returns["value"])),
			"drill": {"path": LENS, "query": lens_query(ctx, "devoluciones")},
		}
	tickets_fact = {"label": _("Tickets"), "value": k["tickets"]["value"], "format": "count"}
	facts = [{"label": _("Without VAT"), "value": k.get("net_sales"), "format": "money"}, tickets_fact]
	credit = k.get("credit") or {}
	if credit.get("provider"):
		facts.append({"label": _pays_later(credit), "value": credit["provider"], "format": "money"})
	charged = k.get("charged") or {}
	return {
		"key": "ventas",
		"label": _("Sales", context="Resultados"),
		"format": "money",
		"value": k["sales"]["value"],
		"prev": k["sales"]["prev"],
		"delta_pct": k["sales"]["delta_pct"],
		"facts": facts,
		"charged": {
			"value": charged.get("value", k["sales"]["value"]),
			"prev": charged.get("prev", k["sales"]["prev"]),
			"facts": [
				{
					"label": _("Without VAT"),
					"value": charged.get("net", k.get("net_sales")),
					"format": "money",
				},
				tickets_fact,
			],
		},
		"spark": _spark(b, "value"),
		"attention": attention,
		"drill": {"label": _("See sales"), "path": LENS, "query": lens_query(ctx, "ventas")},
		"period": _period(b),
	}


def _pays_later(credit: dict) -> str:
	"""«Payjoy pays later» when one provider financed the window's sales."""
	providers = {row.get("provider") for row in credit.get("rows") or [] if row.get("provider")}
	if len(providers) == 1:
		return _("{0} pays later").format(next(iter(providers)))
	return _("Credit providers pay later")


def _credit_enabled() -> bool:
	"""The site sells on credit through a provider (an enabled Credit Provider)."""
	return bool(
		frappe.db.exists("DocType", "Credit Provider") and frappe.db.exists("Credit Provider", {"enabled": 1})
	)


def credito(ctx: dict) -> dict | None:
	"""Sales financed by a credit provider (Payjoy and the like)."""
	if not _credit_enabled():
		return None
	answer, done = _sales_gate("credito", ctx)
	if done:
		return answer
	b = _board(ctx, lite=bool(ctx.get("single_card")))
	credit = b["kpis"].get("credit") or {}
	visible = "provider" in credit
	count = int(credit.get("sales") or 0)
	facts = [
		{"label": _("Sales", context="Resultados"), "value": count, "format": "count"},
		{"label": _("Down payments"), "value": credit.get("charged") or 0.0, "format": "money"},
	]
	items = [
		{
			"name": row["name"],
			"label": " · ".join(part for part in (row["customer"], row["provider"]) if part),
			"value": row.get("pays") if visible else row["charged"],
			"format": "money",
			"href": f"/crm/resultados/documento/{quote('Sales Invoice')}/{quote(row['name'], safe='')}",
			"provider": row["provider"],
			"customer": row["customer"],
			"time": row["time"],
			"price": row["price"],
			"charged": row["charged"],
			**({"pays": row.get("pays")} if visible else {}),
			"missing_price": not row["price"] or (visible and row.get("pays") is None),
		}
		for row in credit.get("rows") or []
	]
	unknown = int(credit.get("unknown") or 0)
	attention = None
	if unknown:
		attention = {
			"label": _("{0} without their credit price: upload the provider's receipt").format(unknown),
			"drill": {"path": LENS, "query": lens_query(ctx, "credito")},
		}
	return {
		"key": "credito",
		"label": _("Credit sales", context="Resultados"),
		"format": "money" if visible else "count",
		"value": credit.get("provider", 0.0) if visible else count,
		"prev": credit.get("prev_provider") if visible else None,
		"value_label": _pays_later(credit) if visible else _("sales", context="Resultados"),
		"facts": facts,
		"items": items,
		"note": None if count else _("No credit sales in this period."),
		"attention": attention,
		"drill": {"label": _("See credit sales"), "path": LENS, "query": lens_query(ctx, "credito")},
		"period": _period(b),
	}


def margen(ctx: dict) -> dict | None:
	user = ctx.get("user") or frappe.session.user
	if sales_reason(user):
		return None
	reason = margin_reason(user)
	if reason or ctx.get("check"):
		return _blocked("margen", reason) if reason else {"key": "margen"}
	b = _board(ctx)
	m = b["kpis"]["margin"]
	if not m.get("net_with_cost"):
		return {
			"key": "margen",
			"label": _("Margin", context="Resultados"),
			"format": "percent",
			"value": None,
			"note": _("No sale in this period has a cost yet, so there is no margin to show."),
			"period": _period(b),
		}
	negatives = m.get("negatives") or []
	attention = None
	if negatives:
		worst = negatives[0]
		attention = {
			"label": _("{0} products sold below cost").format(len(negatives)),
			"drill": {"href": product_url(worst["item_code"], "precio")},
		}
	return {
		"key": "margen",
		"label": _("Margin", context="Resultados"),
		"format": "percent",
		"value": m["pct"],
		"prev": m["prev_pct"],
		"delta_pct": None if m["delta_pct"] is None else round(m["pct"] - m["prev_pct"], 1),
		"delta_unit": "pp",
		"facts": [
			{"label": _("Margin", context="Resultados"), "value": m["value"], "format": "money"},
			{"label": _("Sales with cost"), "value": m["coverage_pct"], "format": "percent"},
		],
		"note": _("Only over lines with a cost; services carry none."),
		"items": [
			{
				"label": row["item_name"] or row["item_code"],
				"value": row["margin"],
				"format": "money",
				"href": product_url(row["item_code"], "precio"),
			}
			for row in negatives[:NEGATIVES_SHOWN]
		],
		"attention": attention,
		"period": _period(b),
	}


def efectivo(ctx: dict) -> dict | None:
	user = ctx.get("user") or frappe.session.user
	reason = cash_reason(user)
	if reason is False:
		return None
	if reason or ctx.get("check"):
		return _blocked("efectivo", reason) if reason else {"key": "efectivo"}
	b = _board(ctx)
	cash = b["kpis"]["cash"]
	attention = None
	if cash["off_count"]:
		attention = {
			"label": _("{0} closings with a difference").format(cash["off_count"]),
			"drill": {"path": LENS, "query": lens_query(ctx, "cierres")},
		}
	elif cash["flagged"]:
		attention = {
			"label": _("{0} cash counts to review").format(cash["flagged"]),
			"drill": {"path": LENS, "query": lens_query(ctx, "cierres")},
		}
	return {
		"key": "efectivo",
		"label": _("Cash", context="Resultados"),
		"format": "signed_money",
		"value": cash["difference"],
		"prev": None,
		"delta_pct": None,
		"facts": [
			{"label": _("Closings", context="Resultados"), "value": cash["closings"], "format": "count"}
		],
		"note": _("Difference between counted and expected cash."),
		"items": [
			{"label": row["mode"], "value": row["amount"], "format": "money"}
			for row in (b.get("by_payment") or [])[:4]
		],
		"attention": attention,
		"drill": {"label": _("See closings"), "path": LENS, "query": lens_query(ctx, "cierres")},
		"period": _period(b),
	}


def por_cobrar(ctx: dict) -> dict | None:
	user = ctx.get("user") or frappe.session.user
	reason = sales_reason(user)
	if reason or ctx.get("check"):
		return _blocked("por_cobrar", reason) if reason else {"key": "por_cobrar"}
	b = _board(ctx)
	ar = b["kpis"]["ar"]
	query = {"segment": "vencidas"}
	if ctx.get("empresa"):
		query["company"] = ctx["empresa"]
	attention = None
	if ar["overdue"]:
		attention = {
			"label": _("{0} overdue in {1} invoices").format(_money(ar["overdue"]), ar["overdue_count"]),
			"drill": {"path": "/crm/cobranza", "query": query},
		}
	return {
		"key": "por_cobrar",
		"label": _("To collect", context="Resultados"),
		"format": "money",
		"value": ar["outstanding"],
		"prev": None,
		"delta_pct": None,
		"facts": [
			{"label": _("Invoices", context="Resultados"), "value": ar["count"], "format": "count"},
			{"label": _("Overdue", context="Resultados"), "value": ar["overdue"], "format": "money"},
		],
		"note": _("What customers owe today, whatever the period."),
		"attention": attention,
		"drill": {
			"label": _("Open Cobranza"),
			"path": "/crm/cobranza",
			"query": {**query, "segment": "todas"},
		},
		"period": _period(b),
	}


def _kpi_card(ctx: dict, key: str, label: str, kpi: dict, fmt: str, **extra) -> dict:
	b = _board(ctx)
	return {
		"key": key,
		"label": label,
		"format": fmt,
		"value": kpi["value"],
		"prev": kpi.get("prev"),
		"delta_pct": kpi.get("delta_pct"),
		"period": _period(b),
		**extra,
	}


def tickets(ctx: dict) -> dict | None:
	answer, done = _sales_gate("tickets", ctx)
	if done:
		return answer
	b = _board(ctx)
	k = b["kpis"]
	return _kpi_card(
		ctx,
		"tickets",
		_("Tickets"),
		k["tickets"],
		"count",
		facts=[
			{
				"label": _("Returns", context="Resultados"),
				"value": k["returns"].get("count") or 0,
				"format": "count",
			}
		],
		spark=_spark(b, "tickets"),
		drill=_drill_sales(ctx),
	)


def ticket_promedio(ctx: dict) -> dict | None:
	answer, done = _sales_gate("ticket_promedio", ctx)
	if done:
		return answer
	b = _board(ctx)
	k = b["kpis"]
	return _kpi_card(
		ctx,
		"ticket_promedio",
		_("Average ticket"),
		k["avg_ticket"],
		"money",
		note=_("Sales divided by tickets; returns are netted."),
		spark=_avg_ticket_spark(b),
		drill=_drill_sales(ctx),
	)


def promedio_diario(ctx: dict) -> dict | None:
	answer, done = _sales_gate("promedio_diario", ctx)
	if done:
		return answer
	b = _board(ctx)
	days = int(b["period"].get("days_elapsed") or 1)
	return _kpi_card(
		ctx,
		"promedio_diario",
		_("Daily average"),
		b["kpis"]["daily_avg"],
		"money",
		note=_("{0} days elapsed").format(days) if days != 1 else _("1 day elapsed"),
		spark=_spark(b, "value"),
		drill=_drill_sales(ctx),
	)


def tendencia(ctx: dict) -> dict | None:
	answer, done = _sales_gate("tendencia", ctx)
	if done:
		return answer
	b = _board(ctx)
	series = b.get("series") or []
	total = b["kpis"]["sales"]
	if not any(row.get("value") for row in series):
		return _no_sales("tendencia", _("Daily trend"), b, size="full")
	prev = b.get("series_prev") or None
	return {
		"key": "tendencia",
		"label": _("Daily trend"),
		"size": "full",
		"format": "money",
		"value": total["value"],
		"prev": total.get("prev"),
		"delta_pct": total.get("delta_pct"),
		"chart": {
			"type": "trend",
			"points": [
				{"date": r["date"], "value": r["value"], "tickets": r.get("tickets") or 0} for r in series
			],
			"prev": [{"date": r["date"], "value": r["value"]} for r in prev] if prev else None,
		},
		"drill": _drill_sales(ctx),
		"period": _period(b),
	}


def meta(ctx: dict) -> dict | None:
	"""The month's sales goal; absent when the window spans months."""
	answer, done = _sales_gate("meta", ctx)
	if done:
		return answer
	b = _board(ctx)
	if not b["period"].get("same_month"):
		return None
	t = b["kpis"].get("target")
	setup = {"label": _("Set the monthly goal"), "href": goal_setup_url()}
	if not t:
		return {
			"key": "meta",
			"label": _("Monthly goal"),
			"format": "percent",
			"value": None,
			"note": _("No shop has a monthly sales goal yet. Set «Monthly sales target» on the shop."),
			"drill": setup,
			"period": _period(b),
		}
	facts = [
		{"label": _("Goal", context="Resultados"), "value": t["target"], "format": "money"},
		{"label": _("Projected", context="Resultados"), "value": t["projected"], "format": "money"},
	]
	if t.get("needed_per_day"):
		facts.append({"label": _("Needed per day"), "value": t["needed_per_day"], "format": "money"})
	return {
		"key": "meta",
		"label": _("Monthly goal"),
		"format": "percent",
		"value": t["attained_pct"],
		"value_label": _("reached", context="Resultados"),
		"facts": facts,
		"chart": {"type": "progress", "pct": t["attained_pct"], "projected_pct": t["projected_pct"]},
		"note": _("{0} of {1} shops have a goal").format(t["shops_with_target"], t["shops_total"])
		if t["shops_with_target"] < t["shops_total"]
		else None,
		"drill": setup,
		"period": _period(b),
	}


def descuentos(ctx: dict) -> dict | None:
	answer, done = _sales_gate("descuentos", ctx)
	if done:
		return answer
	b = _board(ctx)
	d = b["kpis"].get("discount") or {}
	return {
		"key": "descuentos",
		"label": _("Discounts", context="Resultados"),
		"format": "money",
		"value": d.get("value") or 0.0,
		"facts": [{"label": _("Of the sale"), "value": d.get("pct") or 0.0, "format": "percent"}],
		"note": _("Granted on invoiced lines; each seller's share is under Sales by seller."),
		"period": _period(b),
	}


def devoluciones(ctx: dict) -> dict | None:
	answer, done = _sales_gate("devoluciones", ctx)
	if done:
		return answer
	b = _board(ctx)
	r = b["kpis"]["returns"]
	return {
		"key": "devoluciones",
		"label": _("Returns", context="Resultados"),
		"format": "money",
		"value": r["value"],
		"prev": r.get("prev"),
		"delta_pct": r.get("delta_pct"),
		"invert": True,
		"facts": [
			{"label": _("Credit notes"), "value": r.get("count") or 0, "format": "count"},
			{
				"label": _("Before", context="Resultados"),
				"value": r.get("prev_count") or 0,
				"format": "count",
			},
		],
		"drill": {"label": _("See returns"), "path": LENS, "query": lens_query(ctx, "devoluciones")},
		"period": _period(b),
	}


def cancelaciones(ctx: dict) -> dict | None:
	answer, done = _sales_gate("cancelaciones", ctx)
	if done:
		return answer
	b = _board(ctx)
	c = b["kpis"].get("cancelled") or {"count": 0, "value": 0.0, "prev_count": 0}
	return {
		"key": "cancelaciones",
		"label": _("Cancellations", context="Resultados"),
		"format": "count",
		"value": c["count"],
		"prev": c.get("prev_count"),
		"delta_pct": controls.pct_delta(c["count"], c.get("prev_count") or 0),
		"invert": True,
		"facts": [{"label": _("Amount", context="Resultados"), "value": c["value"], "format": "money"}],
		"drill": {"label": _("See cancelled"), "path": LENS, "query": lens_query(ctx, "canceladas")},
		"period": _period(b),
	}


def clientes(ctx: dict) -> dict | None:
	answer, done = _sales_gate("clientes", ctx)
	if done:
		return answer
	b = _board(ctx)
	c = b["kpis"].get("customers") or {}
	named = (c.get("new_customers") or 0) + (c.get("returning_customers") or 0)
	tickets_total = (c.get("named_tickets") or 0) + (c.get("walkin_tickets") or 0)
	return {
		"key": "clientes",
		"label": _("Customers", context="Resultados"),
		"format": "count",
		"value": named,
		"value_label": _("identified", context="Resultados"),
		"facts": [
			{
				"label": _("New", context="Resultados"),
				"value": c.get("new_customers") or 0,
				"format": "count",
			},
			{
				"label": _("Returning", context="Resultados"),
				"value": c.get("returning_customers") or 0,
				"format": "count",
			},
			{
				"label": _("Counter tickets"),
				"value": round((c.get("walkin_tickets") or 0) / tickets_total * 100.0, 1)
				if tickets_total
				else 0.0,
				"format": "percent",
			},
		],
		"note": _("Counter tickets are sales without a named customer."),
		"drill": {"label": _("See customers"), "path": LENS, "query": lens_query(ctx, "clientes")},
		"period": _period(b),
	}


def _bars(key: str, label: str, b: dict, rows: list[dict], fmt: str = "money", **extra) -> dict:
	total = sum(r["value"] for r in rows if r["value"] > 0)
	return {
		"key": key,
		"label": label,
		"size": "wide",
		"format": fmt,
		"value": total,
		"chart": {"type": "bars", "format": fmt, "rows": rows},
		"period": _period(b),
		**extra,
	}


def tiendas(ctx: dict) -> dict | None:
	"""Sales by shop; only when the board covers more than one shop."""
	answer, done = _sales_gate("tiendas", ctx)
	if done:
		return answer
	if ctx.get("tienda"):
		return None
	b = _board(ctx)
	shops = b.get("by_shop") or []
	if len(shops) < 2:
		return None
	rows = [
		{
			"label": s.get("shop_name") or s["shop"],
			"value": s["sales"],
			"share_pct": s.get("share_pct"),
			"delta_pct": s.get("delta_pct"),
			"sub": _("{0} tickets · average {1}", context="Resultados").format(
				s["tickets"], _money(s.get("avg_ticket") or 0)
			),
			"filter": {"tienda": s["shop"]},
		}
		for s in shops
	]
	return _bars("tiendas", _("Sales by shop"), b, rows)


def mix_grupos(ctx: dict) -> dict | None:
	answer, done = _sales_gate("mix_grupos", ctx)
	if done:
		return answer
	b = _board(ctx)
	groups = b.get("by_group") or []
	if not groups:
		return _no_sales("mix_grupos", _("Sales by group"), b)
	show_margin = bool(b.get("margin_visible"))
	rows = []
	for g in groups:
		sub = _("{0} units").format(_qty(g.get("qty")))
		if show_margin and g.get("margin_pct") is not None:
			sub = _("{0} · margin {1} %").format(sub, g["margin_pct"])
		rows.append(
			{
				"label": g["item_group"],
				"value": g["amount"],
				"share_pct": g.get("share_pct"),
				"delta_pct": g.get("delta_pct"),
				"sub": sub,
			}
		)
	return _bars("mix_grupos", _("Sales by group"), b, rows, note=_("Net of VAT, by item group."))


def top_articulos(ctx: dict) -> dict | None:
	answer, done = _sales_gate("top_articulos", ctx)
	if done:
		return answer
	b = _board(ctx)
	items = b.get("top_items") or []
	if not items:
		return _no_sales("top_articulos", _("Top products"), b)
	rows = [
		{
			"label": it.get("item_name") or it["item_code"],
			"value": it["amount"],
			"sub": _("{0} units · {1}").format(_qty(it.get("qty")), it.get("item_group") or it["item_code"]),
			"drill": {"href": product_url(it["item_code"])},
		}
		for it in items
	]
	return _bars("top_articulos", _("Top products"), b, rows, note=_("By net amount, VAT excluded."))


def vendedores(ctx: dict) -> dict | None:
	answer, done = _sales_gate("vendedores", ctx)
	if done:
		return answer
	b = _board(ctx)
	people = [c for c in (b.get("by_cashier") or []) if c.get("tickets") or c.get("sales")]
	if not people:
		return _no_sales("vendedores", _("Sales by seller"), b)
	rows = []
	for c in people:
		bits = [
			_("{0} tickets").format(c["tickets"]),
			_("average {0}").format(_money(c.get("avg_ticket") or 0)),
		]
		if c.get("discount_pct"):
			bits.append(_("{0} % discount").format(c["discount_pct"]))
		if c.get("cancelled_count"):
			bits.append(_("{0} cancelled").format(c["cancelled_count"]))
		rows.append({"label": c.get("full_name") or c["user"], "value": c["sales"], "sub": " · ".join(bits)})
	return _bars("vendedores", _("Sales by seller"), b, rows)


def formas_pago(ctx: dict) -> dict | None:
	answer, done = _sales_gate("formas_pago", ctx)
	if done:
		return answer
	b = _board(ctx)
	modes = b.get("by_payment") or []
	if not modes:
		return _no_sales("formas_pago", _("Payment methods"), b)
	rows = [
		{
			"label": m["mode"],
			"value": m["amount"],
			"share_pct": m.get("share_pct"),
			"sub": _("{0} tickets").format(m.get("tickets") or 0),
		}
		for m in modes
	]
	return _bars(
		"formas_pago",
		_("Payment methods"),
		b,
		rows,
		note=_("Register payments only; invoices made outside the register have none."),
	)


def por_hora(ctx: dict) -> dict | None:
	answer, done = _sales_gate("por_hora", ctx)
	if done:
		return answer
	b = _board(ctx)
	hours = b.get("by_hour") or []
	active = [h for h in hours if h.get("tickets")]
	if not active:
		return _no_sales("por_hora", _("Sales by hour"), b)
	first, last = active[0]["hour"], active[-1]["hour"]
	peak = max(active, key=lambda h: h["sales"])
	return {
		"key": "por_hora",
		"label": _("Sales by hour"),
		"size": "wide",
		"format": "money",
		"value": sum(h["sales"] for h in active),
		"value_label": _("peak at {0}:00").format(peak["hour"]),
		"chart": {
			"type": "columns",
			"axis": "hour",
			"format": "money",
			"rows": [
				{"key": h["hour"], "value": h["sales"], "tickets": h["tickets"]}
				for h in hours[first : last + 1]
			],
		},
		"period": _period(b),
	}


def dia_semana(ctx: dict) -> dict | None:
	answer, done = _sales_gate("dia_semana", ctx)
	if done:
		return answer
	b = _board(ctx)
	days = b.get("by_weekday") or []
	if not any(d.get("tickets") for d in days):
		return _no_sales("dia_semana", _("Sales by weekday"), b)
	return {
		"key": "dia_semana",
		"label": _("Sales by weekday"),
		"size": "wide",
		"format": "money",
		"value": sum(d["sales"] for d in days),
		"chart": {
			"type": "columns",
			"axis": "weekday",
			"format": "money",
			"rows": [{"key": d["weekday"], "value": d["sales"], "tickets": d["tickets"]} for d in days],
		},
		"period": _period(b),
	}


def hora_dia(ctx: dict) -> dict | None:
	answer, done = _sales_gate("hora_dia", ctx)
	if done:
		return answer
	b = _board(ctx)
	grid = b.get("by_hour_weekday") or []
	hours = [h for h in range(24) if any(row[h] for row in grid)]
	if not hours:
		return _no_sales("hora_dia", _("Hour × day"), b)
	first, last = hours[0], hours[-1]
	return {
		"key": "hora_dia",
		"label": _("Hour × day"),
		"size": "wide",
		"format": "money",
		"value": sum(sum(row) for row in grid),
		"chart": {
			"type": "heatmap",
			"format": "money",
			"hours": list(range(first, last + 1)),
			"values": [row[first : last + 1] for row in grid],
		},
		"note": _("Darker cells sold more."),
		"period": _period(b),
	}


def _qty(value) -> str:
	n = float(value or 0)
	return str(int(n)) if n == int(n) else f"{n:.2f}".rstrip("0").rstrip(".")


def scope(ctx: dict) -> dict:
	"""Companies and shops the user may pick on the board."""
	user = ctx.get("user") or frappe.session.user
	memo = _memo_for(user)
	if memo is not None and "all_shops_rows" in memo:
		rows = memo["all_shops_rows"]
	else:
		try:
			rows = data.scoped_shops(user, None)
		except frappe.PermissionError:
			rows = []
	return {
		"companies": sorted({r["company"] for r in rows if r.get("company")}),
		"shops": [
			{"name": r["name"], "label": r.get("shop_name") or r["name"], "company": r.get("company")}
			for r in rows
			if not r.get("is_company_fallback")
		],
	}


def _is_admin(user: str) -> bool:
	return user == "Administrator" or "System Manager" in set(frappe.get_roles(user) or ())


def _first_shop(user: str) -> dict:
	"""What the list shows on a site without any company/shop yet."""
	mine = _is_admin(user)
	return {
		"title": _("Your first shop is still to be created"),
		"message": _("Once it exists, its sales, returns and cash closings show here.")
		if mine
		else _(
			"Whoever manages the business creates it. Its sales, returns and cash closings show here after that."
		),
		"action": {"label": _("Set up shops"), "href": create_shop_url()} if mine else None,
	}


def documents(ctx: dict) -> dict:
	"""The records behind a card (`tipo` in TIPOS) for the same query, limited to what the user may read."""
	user = ctx.get("user") or frappe.session.user
	tipo = ctx.get("tipo") if ctx.get("tipo") in TIPOS else "ventas"
	reason = _cash_role_reason(user) if tipo == "cierres" else _sales_role_reason(user)
	if reason is False:
		reason = _("Cash closings are not available for your user.")
	if reason:
		frappe.throw(reason, frappe.PermissionError)
	shop_reason = _shops_reason(user)
	if shop_reason:
		if not sales_scope.mercado_shops_active() and sales_scope.company_scope(user) is None:
			return {"tipo": tipo, "rows": [], "capped": False, "setup": _first_shop(user)}
		frappe.throw(shop_reason, frappe.PermissionError)
	args = board_args(ctx)
	out = lens.period_documents(
		user,
		TIPOS[tipo],
		args["date_from"],
		args["date_to"],
		args["shop"],
		company=args["company"],
		all_shops=True,
	)
	out["tipo"] = tipo
	out["capped"] = len(out["rows"]) >= lens.MAX_ROWS
	return out


def document(doctype: str, name: str) -> dict:
	"""One ticket or cash closing of the lens (the document's own read permission decides)."""
	if doctype not in ("Sales Invoice", "POS Invoice", "POS Closing Shift"):
		frappe.throw(_("This document does not open here."), frappe.PermissionError)
	out = document_view.get_summary(doctype, name)
	if doctype == "Sales Invoice" and frappe.get_meta(doctype).has_field("crm_deal"):
		deal = frappe.db.get_value(doctype, name, "crm_deal")
		if deal and frappe.has_permission("CRM Deal", "read", doc=deal):
			out["deal"] = deal
	if doctype in ("Sales Invoice", "POS Invoice") and not margin_reason(frappe.session.user):
		out["margin"] = _ticket_margin(doctype, name, len(out.get("items") or []))
	return out


def _ticket_margin(doctype: str, name: str, shown: int) -> dict:
	"""The ticket's cost and profit for whom sees margin (the caller checked)."""
	item_dt = "POS Invoice Item" if doctype == "POS Invoice" else "Sales Invoice Item"
	line_meta = frappe.get_meta(item_dt)
	head_meta = frappe.get_meta(doctype)
	rows = frappe.get_all(
		item_dt,
		filters={"parent": name, "parenttype": doctype, "parentfield": "items"},
		fields=[f for f in MARGIN_LINE_FIELDS if line_meta.has_field(f)],
		order_by="idx asc",
	)
	head = frappe.db.get_value(
		doctype, name, [f for f in MARGIN_HEAD_FIELDS if head_meta.has_field(f)], as_dict=True
	)
	out = ticket_margin(rows, head or {})
	out["lines"] = out["lines"][:shown]
	return out


def _legacy_mercado_bumps(doc, method: str | None) -> bool:
	if not doc or not method:
		return False
	events = (frappe.get_hooks("doc_events") or {}).get(getattr(doc, "doctype", ""), {})
	handlers = events.get(method) or ()
	if isinstance(handlers, str):
		handlers = (handlers,)
	return "mercado.resultados_cards.bump_generation" in handlers


def bump_generation(doc=None, method=None) -> None:
	"""doc_events: a sale or cash closing was submitted or cancelled."""
	if _legacy_mercado_bumps(doc, method):
		return
	frappe.db.after_commit.add(_incr)


def _incr() -> None:
	frappe.cache.incr(frappe.cache.make_key(GEN_KEY))  # nosemgrep: frappe-cache-breaks-multitenancy


def generation() -> int:
	raw = frappe.cache.get(frappe.cache.make_key(GEN_KEY))  # nosemgrep: frappe-cache-breaks-multitenancy
	return int(raw or 0)
