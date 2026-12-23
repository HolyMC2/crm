"""Multi-RFC accountant portfolio summary and company drilldown endpoints."""

from __future__ import annotations

import json
from collections.abc import Iterable, Mapping
from datetime import date, datetime
from typing import Any
from urllib.parse import urlencode

try:
	import frappe
	from frappe import _

	from crm.api import money
except ImportError:
	frappe = None
	money = None

	def _(text: str) -> str:
		return text


CARTERA_ROLES = (
	"Contador",
	"Contador Externo",
	"Despacho",
	"Accounts Manager",
	"System Manager",
)

URGENT_SUBSCRIPTION_STATES = frozenset({"suspended", "past_due", "overdue", "unpaid"})
ATTENTION_SUBSCRIPTION_STATES = frozenset({"trial", "grace", "expiring"})
STATUS_PRIORITY = {"urgente": 0, "atencion": 1, "al_dia": 2}
VALID_ESTADOS = frozenset({"urgente", "atencion", "al_dia"})
# The day the books are locked up to: on Company since ERPNext 16, on Accounts Settings before.
LOCK_FIELDS = ("accounts_frozen_till_date", "acc_frozen_upto")


def _whitelist(fn):
	if frappe is not None and hasattr(frappe, "whitelist"):
		return frappe.whitelist()(fn)
	return fn


def _field(obj: Any, key: str, default: Any = None) -> Any:
	if isinstance(obj, Mapping):
		return obj.get(key, default)
	return getattr(obj, key, default)


def _non_negative_int(value: Any) -> int:
	try:
		return max(0, int(value or 0))
	except (TypeError, ValueError):
		return 0


def _money(value: Any) -> float:
	try:
		return round(float(value or 0), 2)
	except (TypeError, ValueError):
		return 0.0


def _parse_date(value: Any) -> date | None:
	if value is None or value == "":
		return None
	if isinstance(value, datetime):
		return value.date()
	if isinstance(value, date):
		return value
	text = str(value).strip()[:10]
	if not text:
		return None
	try:
		return date.fromisoformat(text)
	except ValueError:
		return None


def compute_open_period_days(accounts_frozen_upto: Any, as_of: date | str | None = None) -> int | None:
	"""Return days elapsed since the latest closed period, or None if no lock date exists."""
	lock_date = _parse_date(accounts_frozen_upto)
	if lock_date is None:
		return None
	ref_date = _parse_date(as_of) or date.today()
	return max(0, (ref_date - lock_date).days)


def classify_empresa_status(
	*,
	unreconciled_bank_count: int = 0,
	draft_invoices_count: int = 0,
	open_period_days: int | None = None,
	has_period_lock: bool = True,
	subscription_health: str = "active",
	pending_fiscal_declarations: int = 0,
	overdue_fiscal_declarations: int = 0,
) -> dict[str, Any]:
	"""Classify a client company into urgente, atencion, or al_dia with Spanish explanations."""
	unreconciled = _non_negative_int(unreconciled_bank_count)
	drafts = _non_negative_int(draft_invoices_count)
	pending_decl = _non_negative_int(pending_fiscal_declarations)
	overdue_decl = _non_negative_int(overdue_fiscal_declarations)
	sub_health = str(subscription_health or "active").strip().lower()

	reasons: list[str] = []
	score = 0

	if sub_health in URGENT_SUBSCRIPTION_STATES:
		score += 40
		reasons.append("Suscripción vencida o suspendida")
	elif sub_health in ATTENTION_SUBSCRIPTION_STATES:
		score += 15
		reasons.append("Suscripción en prueba o por vencer")

	if overdue_decl > 0:
		score += min(35, overdue_decl * 25)
		label = "declaración vencida" if overdue_decl == 1 else "declaraciones vencidas"
		reasons.append(f"{overdue_decl} {label}")

	if pending_decl > 0:
		score += min(25, pending_decl * 15)
		label = "declaración pendiente" if pending_decl == 1 else "declaraciones pendientes"
		reasons.append(f"{pending_decl} {label}")

	if unreconciled > 0:
		score += min(30, unreconciled)
		label = "movimiento sin explicar" if unreconciled == 1 else "movimientos sin explicar"
		reasons.append(f"{unreconciled} {label}")

	if drafts > 0:
		score += min(20, drafts * 3)
		label = "factura en borrador" if drafts == 1 else "facturas en borrador"
		reasons.append(f"{drafts} {label}")

	period_needs_close = False
	if open_period_days is None:
		if not has_period_lock:
			period_needs_close = True
			score += 15
			reasons.append("Sin cierre de periodo registrado")
	else:
		days = _non_negative_int(open_period_days)
		if days >= 30:
			period_needs_close = True
		if days >= 15:
			score += min(25, days // 2)
			reasons.append(f"{days} días sin cerrar periodo")

	score = min(100, score)

	is_urgent = (
		sub_health in URGENT_SUBSCRIPTION_STATES
		or overdue_decl >= 1
		or pending_decl >= 2
		or unreconciled >= 25
		or drafts >= 10
		or (open_period_days is not None and _non_negative_int(open_period_days) >= 45)
	)
	is_attention = (
		sub_health in ATTENTION_SUBSCRIPTION_STATES
		or pending_decl >= 1
		or unreconciled >= 1
		or drafts >= 1
		or period_needs_close
		or (open_period_days is not None and _non_negative_int(open_period_days) >= 15)
	)

	if is_urgent:
		status = "urgente"
	elif is_attention:
		status = "atencion"
	else:
		status = "al_dia"

	return {
		"status": status,
		"urgency_score": score,
		"reasons": reasons,
		"period_needs_close": period_needs_close,
	}


def build_cartera_links(company: str, tenant_url: str | None = None) -> dict[str, str]:
	"""Build deep links into Bancos, Estados, Cierre, and Polizas for a company or external tenant."""
	query = f"?{urlencode({'empresa': company})}" if company else ""
	prefix = ""
	if tenant_url:
		cleaned = str(tenant_url).strip().rstrip("/")
		if cleaned:
			prefix = f"{cleaned}/crm"
	return {
		"bancos": f"{prefix}/bancos{query}",
		"estados": f"{prefix}/bancos/estados{query}",
		"cierre": f"{prefix}/bancos/cierre{query}",
		"polizas": f"{prefix}/bancos/polizas{query}",
	}


def _normalize_company_row(row: Any, *, source: str, as_of: date | None) -> dict[str, Any]:
	company = str(_field(row, "company") or _field(row, "name") or _field(row, "tenant") or "").strip()
	company_name = str(_field(row, "company_name") or company).strip()
	rfc = str(_field(row, "rfc") or _field(row, "tax_id") or "").strip().upper()
	currency = str(_field(row, "currency") or _field(row, "default_currency") or "").strip().upper()
	tenant = str(_field(row, "tenant") or _field(row, "site") or "").strip()
	tenant_url = str(_field(row, "tenant_url") or "").strip()
	if not tenant_url and source == "boat" and tenant:
		tenant_url = tenant if tenant.startswith(("http://", "https://")) else f"https://{tenant}"

	frozen_raw = _field(row, "accounts_frozen_upto")
	frozen_date = _parse_date(frozen_raw)
	explicit_open_days = _field(row, "open_period_days")
	if explicit_open_days is not None and explicit_open_days != "":
		open_period_days: int | None = _non_negative_int(explicit_open_days)
		has_period_lock = True
	elif frozen_date is not None:
		open_period_days = compute_open_period_days(frozen_date, as_of=as_of)
		has_period_lock = True
	else:
		open_period_days = None
		has_period_lock = False

	unreconciled = _non_negative_int(_field(row, "unreconciled_bank_count", 0))
	draft_sales = _non_negative_int(_field(row, "draft_sales_invoices", 0))
	draft_purchases = _non_negative_int(_field(row, "draft_purchase_invoices", 0))
	raw_drafts = _field(row, "draft_invoices_count")
	draft_invoices = (
		_non_negative_int(raw_drafts) if raw_drafts is not None else draft_sales + draft_purchases
	)
	open_ar = _money(_field(row, "open_ar_total", 0))
	open_ap = _money(_field(row, "open_ap_total", 0))
	pending_decl = _non_negative_int(_field(row, "pending_fiscal_declarations", 0))
	overdue_decl = _non_negative_int(_field(row, "overdue_fiscal_declarations", 0))
	sub_health = str(_field(row, "subscription_health", "active") or "active").strip().lower()

	verdict = classify_empresa_status(
		unreconciled_bank_count=unreconciled,
		draft_invoices_count=draft_invoices,
		open_period_days=open_period_days,
		has_period_lock=has_period_lock,
		subscription_health=sub_health,
		pending_fiscal_declarations=pending_decl,
		overdue_fiscal_declarations=overdue_decl,
	)

	return {
		"id": f"{source}:{tenant or 'local'}:{company}",
		"source": source,
		"tenant": tenant,
		"external": bool(tenant_url),
		"company": company,
		"company_name": company_name,
		"rfc": rfc,
		"currency": currency,
		"unreconciled_bank_count": unreconciled,
		"draft_sales_invoices": draft_sales,
		"draft_purchase_invoices": draft_purchases,
		"draft_invoices_count": draft_invoices,
		"accounts_frozen_upto": frozen_date.isoformat() if frozen_date else None,
		"open_period_days": open_period_days,
		"period_needs_close": verdict["period_needs_close"],
		"open_ar_total": open_ar,
		"open_ap_total": open_ap,
		"pending_fiscal_declarations": pending_decl,
		"overdue_fiscal_declarations": overdue_decl,
		"subscription_health": sub_health,
		"status": verdict["status"],
		"urgency_score": verdict["urgency_score"],
		"reasons": verdict["reasons"],
		"links": build_cartera_links(company, tenant_url=tenant_url or None),
	}


def aggregate_cartera(
	companies: Iterable[Any],
	*,
	external_rows: Iterable[Any] | None = None,
	as_of: date | str | None = None,
	estado: str | None = None,
	buscar: str | None = None,
) -> dict[str, Any]:
	"""Aggregate local multi-company and Boat multi-tenant client rows with traffic-light KPIs."""
	ref_date = _parse_date(as_of) or date.today()
	merged: list[dict[str, Any]] = []
	seen: set[str] = set()

	for source, rows in (("local", companies or ()), ("boat", external_rows or ())):
		for row in rows:
			entry = _normalize_company_row(row, source=source, as_of=ref_date)
			if not entry["company"] or entry["id"] in seen:
				continue
			seen.add(entry["id"])
			merged.append(entry)

	merged.sort(
		key=lambda item: (
			STATUS_PRIORITY.get(item["status"], 3),
			-item["urgency_score"],
			item["company_name"].lower(),
			item["rfc"],
		)
	)

	counts = {"todas": len(merged), "urgente": 0, "atencion": 0, "al_dia": 0}
	for item in merged:
		counts[item["status"]] += 1

	kpis = {
		"empresas_atendidas": len(merged),
		"requieren_atencion": counts["urgente"] + counts["atencion"],
		"urgentes": counts["urgente"],
		"con_pendientes": counts["atencion"],
		"al_dia": counts["al_dia"],
		"movimientos_sin_explicar": sum(item["unreconciled_bank_count"] for item in merged),
		"periodos_por_cerrar": sum(1 for item in merged if item["period_needs_close"]),
		"facturas_borrador": sum(item["draft_invoices_count"] for item in merged),
		"total_por_cobrar": _money(sum(item["open_ar_total"] for item in merged)),
		"total_por_pagar": _money(sum(item["open_ap_total"] for item in merged)),
	}

	filtered = merged
	estado_key = str(estado or "").strip().lower()
	if estado_key in VALID_ESTADOS:
		filtered = [item for item in filtered if item["status"] == estado_key]

	needle = str(buscar or "").strip().lower()
	if needle:
		filtered = [
			item
			for item in filtered
			if needle in item["company_name"].lower()
			or needle in item["company"].lower()
			or needle in item["rfc"].lower()
			or needle in item["tenant"].lower()
		]

	return {
		"kpis": kpis,
		"counts": counts,
		"empresas": filtered,
	}


def _require_cartera_role() -> None:
	if not frappe:
		raise RuntimeError("Frappe context is required")
	user = getattr(getattr(frappe, "session", None), "user", None)
	if not user or user == "Guest":
		frappe.throw(
			_("Sign in with accountant permissions to view the client portfolio."),
			frappe.PermissionError,
		)
	roles = set(frappe.get_roles(user) or ())
	if not (roles & set(CARTERA_ROLES)):
		frappe.throw(
			_("You need accountant permissions to view the client portfolio."),
			frappe.PermissionError,
		)
	if money is not None and money.hidden(user):
		frappe.throw(money.reason(), frappe.PermissionError)


def _table_exists(doctype: str) -> bool:
	return bool(frappe.db.exists("DocType", doctype))


def _can_read(doctype: str) -> bool:
	# nosemgrep: unchecked-frappe-permission-call
	return bool(frappe.has_permission(doctype, "read"))


def _sum_outstanding(doctype: str, company: str) -> float:
	if not _table_exists(doctype) or not _can_read(doctype):
		return 0.0
	rows = frappe.get_list(
		doctype,
		filters={"company": company, "docstatus": 1, "outstanding_amount": [">", 0]},
		fields=[{"SUM": "outstanding_amount", "as": "total"}],
	)
	if not rows:
		return 0.0
	return _money(_field(rows[0], "total", 0))


def _count_drafts(doctype: str, company: str) -> int:
	if not _table_exists(doctype) or not _can_read(doctype):
		return 0
	rows = frappe.get_list(
		doctype,
		filters={"company": company, "docstatus": 0},
		fields=[{"COUNT": "name", "as": "total"}],
	)
	if not rows:
		return 0
	return _non_negative_int(_field(rows[0], "total", 0))


def _count_unreconciled_bank(company: str) -> int:
	if not _table_exists("Bank Transaction") or not _can_read("Bank Transaction"):
		return 0
	rows = frappe.get_list(
		"Bank Transaction",
		filters={
			"company": company,
			"docstatus": 1,
			"status": ["in", ["Unreconciled", "Pending"]],
		},
		fields=[{"COUNT": "name", "as": "total"}],
	)
	if not rows:
		return 0
	return _non_negative_int(_field(rows[0], "total", 0))


def _lock_field(doctype: str) -> str | None:
	if not _table_exists(doctype):
		return None
	meta = frappe.get_meta(doctype)
	return next((field for field in LOCK_FIELDS if meta.has_field(field)), None)


def _company_lock_date(company: str, global_frozen_upto: Any) -> Any:
	"""The latest day this company's books are closed up to: its own lock, else the site's, or a year closed later."""
	field = _lock_field("Company")
	own = frappe.db.get_value("Company", company, field) if field else None
	best = _parse_date(own) or _parse_date(global_frozen_upto)
	if _table_exists("Period Closing Voucher") and _can_read("Period Closing Voucher"):
		rows = frappe.get_list(
			"Period Closing Voucher",
			filters={"company": company, "docstatus": 1},
			fields=["period_end_date"],
			order_by="period_end_date desc",
			limit=1,
		)
		if rows:
			pcv_date = _parse_date(_field(rows[0], "period_end_date"))
			if pcv_date and (best is None or pcv_date > best):
				best = pcv_date
	return best.isoformat() if best else None


def _global_frozen_upto() -> Any:
	field = _lock_field("Accounts Settings")
	return frappe.db.get_single_value("Accounts Settings", field) if field else None


def _load_company_metrics(company_row: Mapping[str, Any], global_frozen_upto: Any) -> dict[str, Any]:
	company = str(company_row.get("name") or "").strip()
	draft_sales = _count_drafts("Sales Invoice", company)
	draft_purchases = _count_drafts("Purchase Invoice", company)
	return {
		"company": company,
		"company_name": company_row.get("company_name") or company,
		"rfc": company_row.get("tax_id") or "",
		"currency": company_row.get("default_currency") or "",
		"unreconciled_bank_count": _count_unreconciled_bank(company),
		"draft_sales_invoices": draft_sales,
		"draft_purchase_invoices": draft_purchases,
		"draft_invoices_count": draft_sales + draft_purchases,
		"accounts_frozen_upto": _company_lock_date(company, global_frozen_upto),
		"open_ar_total": _sum_outstanding("Sales Invoice", company),
		"open_ap_total": _sum_outstanding("Purchase Invoice", company),
	}


def _parse_external_tenants(external_tenants: Any) -> list[dict[str, Any]]:
	if not external_tenants:
		return []
	if isinstance(external_tenants, str):
		try:
			parsed = json.loads(external_tenants)
		except ValueError:
			return []
		return parsed if isinstance(parsed, list) else []
	if isinstance(external_tenants, Iterable):
		return [row for row in external_tenants if isinstance(row, Mapping)]
	return []


@_whitelist
def resumen_cartera(
	estado: str | None = None,
	buscar: str | None = None,
	external_tenants: Any = None,
) -> dict[str, Any]:
	"""Return the accountant's multi-RFC portfolio summary with traffic-light urgency."""
	_require_cartera_role()
	local_rows: list[dict[str, Any]] = []
	if _table_exists("Company") and _can_read("Company"):
		global_frozen = _global_frozen_upto()
		companies = frappe.get_list(
			"Company",
			fields=["name", "company_name", "tax_id", "default_currency"],
			order_by="name asc",
		)
		for row in companies or ():
			local_rows.append(_load_company_metrics(row, global_frozen))

	external_rows = _parse_external_tenants(external_tenants)
	return aggregate_cartera(
		local_rows,
		external_rows=external_rows,
		estado=estado,
		buscar=buscar,
	)


@_whitelist
def detalle_empresa_cartera(company: str) -> dict[str, Any]:
	"""Return detailed portfolio metrics and quick-jump links for one client company."""
	_require_cartera_role()
	target = str(company or "").strip()
	if not target:
		frappe.throw(_("Choose a company to inspect."), frappe.ValidationError)
	if not _table_exists("Company") or not frappe.has_permission("Company", "read", target):
		frappe.throw(_("You do not have access to that company."), frappe.PermissionError)
	row = frappe.db.get_value(
		"Company",
		target,
		["name", "company_name", "tax_id", "default_currency"],
		as_dict=True,
	)
	if not row:
		frappe.throw(_("We could not find that company."), frappe.DoesNotExistError)
	metrics = _load_company_metrics(row, _global_frozen_upto())
	return _normalize_company_row(metrics, source="local", as_of=date.today())
