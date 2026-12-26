# Copyright (c) 2026, Doco México
# For license information, please see license.txt

"""Shop, company, and SQL scope resolution for Resultados (Mercado + Native SaaS)."""

from __future__ import annotations

import json

import frappe
from frappe import _
from frappe.utils import cstr, flt

NATIVE_SETTINGS_KEY = "doco_shop_settings_v1"
NATIVE_SETTINGS_PARENT = "Doco Tiendas Settings"
NATIVE_SESSION_SHOP_KEY = "muelle_active_shop"
ALL_SHOPS = "__all__"
MANAGER_ROLES = frozenset({"Sales Manager", "Accounts User", "Accounts Manager", "System Manager"})


def _installed_apps() -> set[str]:
	return set(frappe.get_installed_apps() or ())


def mercado_installed() -> bool:
	return "mercado" in _installed_apps()


def _scope_attr(module: str, fn_name: str):
	"""Prefer `doco.tiendas.<module>.<fn_name>` when doco owns shops, with clean fallback to `mercado.services`."""
	candidates = []
	if "doco" in _installed_apps():
		candidates.append(f"doco.tiendas.{module}.{fn_name}")
	if mercado_installed():
		candidates.append(f"mercado.services.{module}.{fn_name}")
	for dotted in candidates:
		try:
			return frappe.get_attr(dotted)
		except (ImportError, AttributeError, KeyError):
			continue
	return None


def mercado_shops_active() -> bool:
	"""True when `doco.tiendas` or `mercado` has active `Mercado Shop` isolation enabled."""
	if not frappe.db.exists("DocType", "Mercado Shop"):
		return False
	fn = _scope_attr("scope", "shops_enabled")
	if fn is None:
		return False
	try:
		return bool(fn())
	except Exception:
		return False


def _req_cache(user: str, gen: int) -> dict:
	"""Per-request memo invalidated whenever user, generation, or _resultados_cards resets."""
	cache = getattr(frappe.local, "_resultados_sales_ctx", None)
	if not isinstance(cache, dict) or cache.get("_key") != (user, gen):
		cache = {"_key": (user, gen)}
		frappe.local._resultados_sales_ctx = cache
	return cache


def clear_request_cache() -> None:
	frappe.local._resultados_sales_ctx = None


def company_scope(user: str) -> set[str] | None:
	"""Companies the user's Company User Permissions allow on Sales Invoice."""
	from frappe.core.doctype.user_permission.user_permission import get_user_permissions

	rows = get_user_permissions(user).get("Company") or []
	allowed = {
		r.get("doc")
		for r in rows
		if r.get("doc") and (not r.get("applicable_for") or r.get("applicable_for") == "Sales Invoice")
	}
	return allowed or None


def _read_native_targets() -> dict[str, float]:
	"""Monthly sales targets stored by doco.erp_experience.tiendas_ajustes for native tenants."""
	try:
		raw = frappe.db.get_default(NATIVE_SETTINGS_KEY, NATIVE_SETTINGS_PARENT)
	except Exception:
		return {}
	if not raw:
		return {}
	parsed = raw
	if isinstance(parsed, str):
		try:
			parsed = json.loads(parsed)
		except (TypeError, ValueError):
			return {}
	if not isinstance(parsed, dict):
		return {}
	return {
		str(key): flt(val.get("monthly_sales_target"))
		for key, val in parsed.items()
		if isinstance(val, dict) and flt(val.get("monthly_sales_target")) > 0
	}


def _native_stores_via_doco(user: str) -> list[dict] | None:
	"""Read authorized native stores from doco.erp_experience.tiendas_ajustes when available."""
	if "doco" not in _installed_apps():
		return None
	try:
		from doco.erp_experience import tiendas_ajustes
	except ImportError:
		return None
	try:
		allowed = tiendas_ajustes._native_allowed_stores(user)
	except Exception:
		return None
	targets = _read_native_targets()
	out = []
	for row in allowed or []:
		kind = row.get("kind") or ""
		wh = cstr(row.get("default_warehouse") or "").strip()
		out.append(
			{
				"name": row["name"],
				"shop_name": cstr(row.get("label") or row["name"]),
				"company": cstr(row.get("company") or ""),
				"default_warehouse": wh,
				"warehouses": [wh] if wh else [],
				"pos_profiles": list(row.get("pos_profiles") or ()),
				"monthly_sales_target": targets.get(row["name"], 0.0),
				"is_company_fallback": kind == "company",
			}
		)
	return out


def _native_stores_direct(user: str) -> list[dict]:
	"""Native store discovery without Mercado or Doco: POS Store -> POS Profile -> Company."""
	targets = _read_native_targets()
	is_admin = user == "Administrator" or "System Manager" in set(frappe.get_roles(user) or ())

	# 1. POS Store (posawesome) if present
	if frappe.db.exists("DocType", "POS Store"):
		stores = frappe.get_all(
			"POS Store",
			fields=["name", "store_name", "company"],
			order_by="store_name asc, name asc",
		)
		if stores:
			store_names = [s.name for s in stores]
			wh_by_store: dict[str, list[str]] = {}
			if frappe.db.exists("DocType", "POS Store Warehouse"):
				for r in frappe.get_all(
					"POS Store Warehouse",
					filters={"parent": ["in", store_names]},
					fields=["parent", "warehouse"],
				):
					if r.warehouse:
						wh_by_store.setdefault(r.parent, []).append(r.warehouse)
			prof_by_store: dict[str, list[str]] = {}
			if frappe.db.exists("DocType", "POS Store Profile"):
				for r in frappe.get_all(
					"POS Store Profile",
					filters={"parent": ["in", store_names]},
					fields=["parent", "pos_profile"],
				):
					if r.pos_profile:
						prof_by_store.setdefault(r.parent, []).append(r.pos_profile)

			rows = [
				{
					"name": s.name,
					"shop_name": cstr(s.store_name or s.name),
					"company": cstr(s.company or ""),
					"default_warehouse": (wh_by_store.get(s.name) or [""])[0],
					"warehouses": wh_by_store.get(s.name) or [],
					"pos_profiles": prof_by_store.get(s.name) or [],
					"monthly_sales_target": targets.get(s.name, 0.0),
					"is_company_fallback": False,
				}
				for s in stores
			]
			if is_admin:
				return rows
			return _filter_native_stores_for_user(rows, user)

	# 2. POS Profile (ERPNext native POS) if present
	if frappe.db.exists("DocType", "POS Profile"):
		profiles = frappe.get_all(
			"POS Profile",
			filters={"disabled": 0},
			fields=["name", "company", "warehouse"],
			order_by="name asc",
		)
		if profiles:
			rows = [
				{
					"name": p.name,
					"shop_name": cstr(p.name),
					"company": cstr(p.company or ""),
					"default_warehouse": cstr(p.warehouse or ""),
					"warehouses": [p.warehouse] if p.warehouse else [],
					"pos_profiles": [p.name],
					"monthly_sales_target": targets.get(p.name, 0.0),
					"is_company_fallback": False,
				}
				for p in profiles
			]
			if is_admin:
				return rows
			return _filter_native_stores_for_user(rows, user)

	# 3. Company fallback (pure ERPNext with no POS setup)
	companies = frappe.get_all(
		"Company",
		fields=["name", "company_name"],
		order_by="name asc",
	)
	return [
		{
			"name": c.name,
			"shop_name": cstr(c.company_name or c.name),
			"company": c.name,
			"default_warehouse": "",
			"warehouses": [],
			"pos_profiles": [],
			"monthly_sales_target": targets.get(c.name, 0.0),
			"is_company_fallback": True,
		}
		for c in companies
	]


def _filter_native_stores_for_user(rows: list[dict], user: str) -> list[dict]:
	"""Restrict native stores when the user has explicit POS Store Assignment or POS Profile User rows."""
	assigned_stores: set[str] = set()
	assigned_companies: set[str] = set()
	if frappe.db.exists("DocType", "POS Store Assignment"):
		for g in frappe.get_all(
			"POS Store Assignment",
			filters={"user": user, "enabled": 1},
			fields=["scope_type", "store", "company"],
		):
			if g.scope_type == "Store" and g.store:
				assigned_stores.add(g.store)
			elif g.company:
				assigned_companies.add(g.company)

	all_profiles = sorted({p for r in rows for p in r.get("pos_profiles") or ()})
	user_profiles: set[str] = set()
	if all_profiles and frappe.db.exists("DocType", "POS Profile User"):
		user_profiles = set(
			frappe.get_all(
				"POS Profile User",
				filters={"user": user, "parent": ["in", all_profiles]},
				pluck="parent",
			)
		)

	matched = [
		row
		for row in rows
		if row["name"] in assigned_stores
		or (row["company"] and row["company"] in assigned_companies)
		or bool(set(row.get("pos_profiles") or ()) & user_profiles)
	]
	if matched:
		return matched
	if set(frappe.get_roles(user) or ()) & MANAGER_ROLES:
		return rows
	return []


def scoped_shops(user: str, shop: str | None = None, company: str | None = None) -> list[dict]:
	"""Authorized shops for `user` inside Company User Permissions (Mercado when active, else native)."""
	allowed_companies = company_scope(user)
	if company and allowed_companies is not None and company not in allowed_companies:
		frappe.throw(
			_("You do not have access to the company {0}.").format(company),
			frappe.PermissionError,
		)

	if mercado_shops_active():
		rows = _mercado_scoped_shops(user, allowed_companies)
	else:
		rows = _native_scoped_shops(user, allowed_companies)

	if company:
		rows = [r for r in rows if r.get("company") == company]
	if shop and shop not in {r["name"] for r in rows}:
		frappe.throw(
			_("You do not have access to the shop {0}.").format(shop),
			frappe.PermissionError,
		)
	return rows


def _mercado_scoped_shops(user: str, allowed_companies: set[str] | None) -> list[dict]:
	fn = _scope_attr("scope", "get_user_shops")
	if fn is None:
		return []
	shops = fn(user)
	filters: dict = {"status": "Active"}
	if shops != ["*"]:
		if not shops:
			return []
		filters["name"] = ["in", shops]
	rows = frappe.get_all(
		"Mercado Shop",
		filters=filters,
		fields=["name", "shop_name", "company", "default_warehouse", "monthly_sales_target"],
		order_by="shop_name asc",
	)
	if allowed_companies is not None:
		rows = [r for r in rows if r.get("company") in allowed_companies]
	return [dict(r) for r in rows]


def _native_scoped_shops(user: str, allowed_companies: set[str] | None) -> list[dict]:
	rows = _native_stores_via_doco(user)
	if rows is None:
		rows = _native_stores_direct(user)
	if allowed_companies is not None:
		rows = [r for r in rows if r.get("company") in allowed_companies]
	# Ensure pure-company fallback if stores exist for another company but this user has a readable company
	# without any POS Store / POS Profile yet.
	if not rows and allowed_companies is None:
		companies = frappe.get_all("Company", fields=["name", "company_name"], order_by="name asc")
		targets = _read_native_targets()
		rows = [
			{
				"name": c.name,
				"shop_name": cstr(c.company_name or c.name),
				"company": c.name,
				"default_warehouse": "",
				"warehouses": [],
				"pos_profiles": [],
				"monthly_sales_target": targets.get(c.name, 0.0),
				"is_company_fallback": True,
			}
			for c in companies
		]
	elif not rows and allowed_companies is not None:
		# Check if allowed companies actually exist as Company records (when no POS Store exists for them).
		existing = frappe.get_all(
			"Company",
			filters={"name": ["in", sorted(allowed_companies)]},
			fields=["name", "company_name"],
			order_by="name asc",
		)
		# Only synthesize company fallback if the site doesn't have explicit stores blocking this company.
		has_stores = bool(frappe.db.exists("DocType", "POS Store") and frappe.db.exists("POS Store", {}))
		if existing and not has_stores:
			targets = _read_native_targets()
			rows = [
				{
					"name": c.name,
					"shop_name": cstr(c.company_name or c.name),
					"company": c.name,
					"default_warehouse": "",
					"warehouses": [],
					"pos_profiles": [],
					"monthly_sales_target": targets.get(c.name, 0.0),
					"is_company_fallback": True,
				}
				for c in existing
			]
	return rows


def session_shop(user: str) -> str | None:
	"""Active working shop for `user`, or None for all shops."""
	if mercado_shops_active():
		fn = _scope_attr("scope", "get_session_shop")
		if fn is None:
			return None
		try:
			return fn(user)
		except Exception:
			return None
	stored = cstr(frappe.defaults.get_user_default(NATIVE_SESSION_SHOP_KEY, user) or "").strip()
	if not stored or stored == ALL_SHOPS:
		return None
	return stored


def user_has_no_shops_reason(user: str) -> str | None:
	"""Explain why `user` has no visible shops/companies, or return None when scoped."""
	if mercado_shops_active():
		fn = _scope_attr("scope", "get_user_shops")
		shops = fn(user) if fn is not None else []
		if shops != ["*"] and not shops:
			return _("You have no shop assigned. Ask your manager to give you access to your shop.")
		if not scoped_shops(user, None):
			return _(
				"Your shops belong to a company your user cannot see. Ask your manager to check your access."
			)
		return None

	if not scoped_shops(user, None):
		allowed = company_scope(user)
		if allowed is not None:
			return _(
				"Your shops belong to a company your user cannot see. Ask your manager to check your access."
			)
		return _("Set up a company or shop to see sales results here.")
	return None


def sql_scope(column: str, values: list[str] | None) -> str:
	"""SQL IN clause for trusted column names; every data value is database-escaped."""
	if values is None:
		return "1=1"
	if not values:
		return "1=0"
	return f"{column} IN ({', '.join(frappe.db.escape(v) for v in values)})"


def _native_permission_conditions(doctype: str, user: str | None) -> str | None:
	"""Honor any ERPNext/doco/posawesome permission_query_conditions hooks on `doctype`."""
	actor = user or frappe.session.user
	if actor == "Administrator":
		return None
	hooks = (frappe.get_hooks("permission_query_conditions") or {}).get(doctype) or []
	if isinstance(hooks, str):
		hooks = [hooks]
	clauses = []
	for path in hooks:
		if path.startswith(("mercado.", "doco.tiendas.")) and not mercado_shops_active():
			continue
		try:
			cond = frappe.get_attr(path)(actor)
		except Exception:
			continue
		if cond:
			clauses.append(f"({cond})")
	return " AND ".join(clauses) if clauses else None


def invoice_condition(
	table: str = "`tabSales Invoice`",
	user: str | None = None,
	*,
	shops: list[str] | None = None,
	shop_rows: list[dict] | None = None,
	doctype: str = "Sales Invoice",
) -> str:
	"""SQL predicate scoping invoices to the authorized shops without leaking across shops."""
	if mercado_shops_active():
		fn = _scope_attr("data_scope", "invoice_condition")
		if fn is None:
			return "1=0"
		try:
			return fn(table, user, shops=shops)
		except Exception:
			return "1=0"

	clauses: list[str] = []
	perm_cond = _native_permission_conditions(doctype, user)
	if perm_cond:
		if table != f"`tab{doctype}`":
			perm_cond = perm_cond.replace(f"`tab{doctype}`.", f"{table}.")
		clauses.append(f"({perm_cond})")

	if shops is not None and shop_rows:
		selected = [r for r in shop_rows if r["name"] in set(shops)]
		if not selected:
			return "1=0"
		# Only narrow by POS Profile / Warehouse when the shop is not a pure Company fallback
		# AND either a single shop was explicitly filtered or the shop defines profiles/warehouses.
		non_fallback = [r for r in selected if not r.get("is_company_fallback")]
		if non_fallback and (len(selected) < len(shop_rows) or len(shops) == 1):
			profiles = sorted({p for r in non_fallback for p in (r.get("pos_profiles") or ()) if p})
			warehouses = sorted(
				{
					w
					for r in non_fallback
					for w in (r.get("default_warehouse"), *(r.get("warehouses") or ()))
					if w
				}
			)
			if profiles or warehouses:
				child = "tabPOS Invoice Item" if doctype == "POS Invoice" else "tabSales Invoice Item"
				parts = []
				if profiles:
					parts.append(sql_scope(f"{table}.pos_profile", profiles))
				if warehouses:
					wh = sql_scope("scope_line.warehouse", warehouses)
					parts.append(
						f"(COALESCE({table}.pos_profile, '') = '' AND EXISTS "
						f"(SELECT 1 FROM `{child}` scope_line "
						f"WHERE scope_line.parent = {table}.name AND ({wh})))"
					)
				clauses.append(f"({' OR '.join(parts)})")

	return " AND ".join(clauses) if clauses else "1=1"
