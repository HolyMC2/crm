"""CRM's cards for Resultados (the `muelle_resultados_cards` hook)."""

from __future__ import annotations

import frappe
from frappe import _
from frappe.utils import add_days, add_months, add_years, get_first_day, get_last_day, getdate, nowdate

MANAGER_ROLES = {"Sales Manager", "System Manager"}
EMBUDO = "/crm/pipeline-analysis"
ENCUESTAS = "/crm/encuestas"


def window(periodo: str, today=None, desde: str | None = None, hasta: str | None = None):
	"""(from, to) as dates for a Resultados period; unknown is Mes."""
	day = getdate(today or nowdate())
	if periodo == "hoy":
		return day, day
	if periodo == "ayer":
		y = add_days(day, -1)
		return y, y
	if periodo == "semana":
		return add_days(day, -day.weekday()), day
	if periodo == "mes_anterior":
		start = get_first_day(add_months(day, -1))
		return start, get_last_day(start)
	if periodo == "rango" and desde and hasta:
		return getdate(desde), getdate(hasta)
	return get_first_day(day), day


def compare_window(compara: str, start, end):
	"""The comparison window, or None for «Sin comparar»."""
	if compara == "no":
		return None
	if compara == "anio":
		return add_years(start, -1), add_years(end, -1)
	length = (end - start).days + 1
	return add_days(start, -length), add_days(start, -1)


def _reason(user: str) -> str | None:
	if not frappe.has_permission("CRM Deal", "read", user=user):
		return _("Ask your manager for permission to read deals.")
	if user != "Administrator" and not set(frappe.get_roles(user)) & MANAGER_ROLES:
		return False  # not a manager: the card does not apply (absent, not blocked)
	return None


def _pct(value, prev):
	if prev in (None, 0) or value is None:
		return None
	return round((value - prev) / prev * 100, 1)


def _period(ctx: dict, start, end, other) -> dict:
	return {
		"from": str(start),
		"to": str(end),
		"compare": ctx.get("compara") or "anterior",
		"compare_from": str(other[0]) if other else None,
		"compare_to": str(other[1]) if other else None,
	}


def tratos(ctx: dict) -> dict | None:
	from crm.api import dashboard

	user = ctx.get("user") or frappe.session.user
	reason = _reason(user)
	if reason is False:
		return None
	if reason:
		return {"key": "tratos", "blocked_reason": reason}
	if ctx.get("check"):
		return {"key": "tratos"}
	start, end = window(ctx.get("periodo") or "mes", None, ctx.get("desde"), ctx.get("hasta"))
	won = dashboard.get_won_deals(str(start), str(end))
	value = int(won.get("value") or 0)
	other = compare_window(ctx.get("compara") or "anterior", start, end)
	prev = None
	if other:
		prev = int(dashboard.get_won_deals(str(other[0]), str(other[1])).get("value") or 0)
	average = dashboard.get_average_won_deal_value(str(start), str(end))
	ongoing = dashboard.get_ongoing_deals(str(start), str(end))
	facts = [
		{"label": _("Average won"), "value": average.get("value") or 0, "format": "money"},
		{"label": _("Opened, still open"), "value": int(ongoing.get("value") or 0), "format": "count"},
	]
	return {
		"key": "tratos",
		"label": _("Won deals"),
		"format": "count",
		"value": value,
		"prev": prev,
		"delta_pct": _pct(value, prev),
		"period": _period(ctx, start, end, other),
		"facts": facts,
		"note": _("By closing date; the amount is what was agreed, not what was invoiced."),
		"drill": {"label": _("Open the funnel"), "path": EMBUDO, "query": {}},
	}


def _encuestas_service():
	"""doco's Encuestas service, or None on a site without doco or with a doco too old to count by dates."""
	if "doco" not in frappe.get_installed_apps():
		return None
	try:
		from doco.encuestas import service
	except ImportError:
		return None
	return service if hasattr(service, "recommendation_between") else None


def encuestas(ctx: dict) -> dict | None:
	service = _encuestas_service()
	if service is None or not service.may_read():
		return None
	if ctx.get("check"):
		return {"key": "encuestas"}
	start, end = window(ctx.get("periodo") or "mes", None, ctx.get("desde"), ctx.get("hasta"))
	now = service.recommendation_between(start, end)
	other = compare_window(ctx.get("compara") or "anterior", start, end)
	prev = service.recommendation_between(*other)["value"] if other else None
	value = now["value"]
	if value is None:
		note = _("No answers yet in this period.", context="Encuestas")
	elif now["few"]:
		note = _("Still few answers")
	else:
		note = _("% happy minus % unhappy")
	return {
		"key": "encuestas",
		"label": _("Recommendation"),
		"format": "signed",
		"value": value,
		"prev": prev,
		# Points, not a percentage: the number already is one (-100..100).
		"delta_pct": value - prev if value is not None and prev is not None else None,
		"delta_unit": "pp",
		"period": _period(ctx, start, end, other),
		"facts": [
			{"label": _("Happy (9–10)", context="Encuestas"), "value": now["promoter"], "format": "count"},
			{"label": _("Neutral (7–8)", context="Encuestas"), "value": now["passive"], "format": "count"},
			{"label": _("Unhappy (0–6)", context="Encuestas"), "value": now["detractor"], "format": "count"},
		],
		"note": note,
		"drill": {"label": _("See the answers"), "path": ENCUESTAS, "query": {"view": "todas"}},
	}


# Native sales cards, scope, documents lens and generation counter (moved from mercado).
from crm.resultados_sales.cards import (
	COMPARAS,
	CTX,
	GEN_KEY,
	LENS,
	PERIODOS,
	TIPOS,
	board_args,
	bump_generation,
	cancelaciones,
	cash_reason,
	clientes,
	credito,
	descuentos,
	devoluciones,
	dia_semana,
	document,
	documents,
	efectivo,
	formas_pago,
	generation,
	hora_dia,
	lens_query,
	margen,
	margin_reason,
	meta,
	mix_grupos,
	por_cobrar,
	por_hora,
	promedio_diario,
	sales_reason,
	scope,
	tendencia,
	ticket_promedio,
	tickets,
	tiendas,
	top_articulos,
	vendedores,
	ventas,
)
from crm.resultados_sales.cards import window as sales_window
