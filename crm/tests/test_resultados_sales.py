"""Focused unit tests for CRM's native Resultados sales cards, scope, and documents lens."""

from __future__ import annotations

import calendar
import importlib
import importlib.util
import json
import sys
import types
import unittest
from datetime import date, datetime, timedelta
from pathlib import Path
from unittest.mock import patch


def _ensure_frappe_stub() -> bool:
	"""Install a minimal Frappe stub only when running bench-free without frappe."""
	if importlib.util.find_spec("frappe") is not None:
		return False

	class PermissionError(Exception):
		pass

	class ValidationError(Exception):
		pass

	class AuthenticationError(Exception):
		pass

	def _parse_date(val) -> date:
		if isinstance(val, datetime):
			return val.date()
		if isinstance(val, date):
			return val
		return date.fromisoformat(str(val)[:10])

	def _add_days(d, days: int) -> date:
		return _parse_date(d) + timedelta(days=int(days))

	def _add_months(d, months: int) -> date:
		dt = _parse_date(d)
		m = dt.month - 1 + int(months)
		y = dt.year + m // 12
		m = m % 12 + 1
		day = min(dt.day, calendar.monthrange(y, m)[1])
		return date(y, m, day)

	def _add_years(d, years: int) -> date:
		dt = _parse_date(d)
		y = dt.year + int(years)
		day = min(dt.day, calendar.monthrange(y, dt.month)[1])
		return date(y, dt.month, day)

	def _first_day(d) -> date:
		dt = _parse_date(d)
		return date(dt.year, dt.month, 1)

	def _last_day(d) -> date:
		dt = _parse_date(d)
		return date(dt.year, dt.month, calendar.monthrange(dt.year, dt.month)[1])

	def _flt(val, precision: int | None = None) -> float:
		try:
			num = float(val or 0)
		except (TypeError, ValueError):
			num = 0.0
		return round(num, precision) if precision is not None else num

	def _cint(val) -> int:
		try:
			return int(float(val or 0))
		except (TypeError, ValueError):
			return 0

	def _cstr(val) -> str:
		return "" if val is None else str(val)

	class _AfterCommit:
		def __init__(self):
			self._callbacks = []

		def add(self, fn):
			self._callbacks.append(fn)

		def run(self):
			cbs, self._callbacks = self._callbacks, []
			for fn in cbs:
				fn()

		def reset(self):
			self._callbacks.clear()

	class _FakeCache:
		def __init__(self):
			self._store: dict[str, object] = {}

		def make_key(self, key: str) -> str:
			return f"site:{key}"

		def get(self, key: str):
			return self._store.get(key)

		def get_value(self, key: str):
			return self._store.get(self.make_key(key))

		def set_value(self, key: str, value, expires_in_sec: int | None = None):
			self._store[self.make_key(key)] = value

		def incr(self, key: str) -> int:
			val = int(self._store.get(key) or 0) + 1
			self._store[key] = val
			return val

	class _FakeDict(dict):
		def __getattr__(self, item):
			try:
				return self[item]
			except KeyError as exc:
				raise AttributeError(item) from exc

		def __setattr__(self, key, value):
			self[key] = value

	frappe_mod = types.ModuleType("frappe")
	frappe_mod.PermissionError = PermissionError
	frappe_mod.ValidationError = ValidationError
	frappe_mod.AuthenticationError = AuthenticationError
	frappe_mod._dict = _FakeDict
	frappe_mod._ = lambda msg, lang=None, context=None: msg

	def _throw(msg, exc=ValidationError, title=None):
		raise exc(msg)

	frappe_mod.throw = _throw
	frappe_mod.local = types.SimpleNamespace(_resultados_cards=None, _resultados_sales_ctx=None)
	frappe_mod.session = types.SimpleNamespace(user="Administrator")
	frappe_mod.cache = _FakeCache()
	frappe_mod.db = types.SimpleNamespace(
		after_commit=_AfterCommit(),
		exists=lambda *a, **kw: False,
		get_value=lambda *a, **kw: None,
		get_default=lambda *a, **kw: None,
		has_column=lambda *a, **kw: False,
		sql=lambda *a, **kw: [],
		escape=lambda v: "'" + str(v).replace("'", "''") + "'",
	)
	frappe_mod.defaults = types.SimpleNamespace(
		get_global_default=lambda key: "MXN" if key == "currency" else None,
		get_user_default=lambda *a, **kw: None,
		set_user_default=lambda *a, **kw: None,
		clear_user_default=lambda *a, **kw: None,
	)
	frappe_mod.permissions = types.SimpleNamespace(
		get_role_permissions=lambda meta, user=None: {"read": 1, "if_owner": {}},
	)
	frappe_mod.get_hooks = lambda name=None: [] if name else {}
	frappe_mod.get_installed_apps = lambda: ["frappe", "erpnext", "crm", "doco"]
	frappe_mod.get_roles = lambda user=None: ["System Manager"] if user == "Administrator" else []
	frappe_mod.has_permission = lambda *a, **kw: True
	frappe_mod.get_all = lambda *a, **kw: []
	frappe_mod.get_list = lambda *a, **kw: []
	frappe_mod.get_doc = lambda *a, **kw: None
	frappe_mod.get_cached_doc = lambda *a, **kw: None
	frappe_mod.get_meta = lambda dt: types.SimpleNamespace(
		has_field=lambda f: False,
		get_valid_columns=lambda: [],
		get_table_fields=lambda: [],
		get_field=lambda f: types.SimpleNamespace(options=""),
	)
	frappe_mod.log_error = lambda *a, **kw: None
	frappe_mod.logger = lambda *a, **kw: types.SimpleNamespace(exception=lambda *x, **y: None)

	def _get_attr(path: str):
		mod_name, attr = path.rsplit(".", 1)
		mod = importlib.import_module(mod_name)
		return getattr(mod, attr)

	frappe_mod.get_attr = _get_attr

	def _whitelist(*args, **kwargs):
		if args and callable(args[0]) and not kwargs:
			return args[0]
		return lambda fn: fn

	frappe_mod.whitelist = _whitelist

	utils_mod = types.ModuleType("frappe.utils")
	utils_mod.flt = _flt
	utils_mod.cint = _cint
	utils_mod.cstr = _cstr
	utils_mod.getdate = _parse_date
	utils_mod.add_days = _add_days
	utils_mod.add_months = _add_months
	utils_mod.add_years = _add_years
	utils_mod.date_diff = lambda d1, d2: (_parse_date(d1) - _parse_date(d2)).days
	utils_mod.get_first_day = _first_day
	utils_mod.get_last_day = _last_day
	utils_mod.nowdate = lambda: "2026-10-14"
	utils_mod.now = lambda: "2026-10-14 12:00:00"
	utils_mod.split_emails = lambda s: [x.strip() for x in str(s or "").split(",") if x.strip()]
	utils_mod.validate_email_address = lambda s, throw=False: s
	frappe_mod.utils = utils_mod
	frappe_mod.__path__ = []
	frappe_mod.__version__ = "16.0.0"

	up_mod = types.ModuleType("frappe.core.doctype.user_permission.user_permission")
	up_mod.get_user_permissions = lambda user=None: {}
	file_api_mod = types.ModuleType("frappe.core.api.file")
	file_api_mod.get_max_file_size = lambda: 10 * 1024 * 1024
	rl_mod = types.ModuleType("frappe.rate_limiter")
	rl_mod.rate_limit = lambda **kw: lambda fn: fn
	tr_mod = types.ModuleType("frappe.translate")
	tr_mod.get_all_translations = lambda lang: {}
	tf_mod = types.ModuleType("frappe.twofactor")
	tf_mod.should_run_2fa = lambda user=None: False

	sys.modules["frappe"] = frappe_mod
	sys.modules["frappe.utils"] = utils_mod
	sys.modules["frappe.rate_limiter"] = rl_mod
	sys.modules["frappe.translate"] = tr_mod
	sys.modules["frappe.twofactor"] = tf_mod
	if "bs4" not in sys.modules:
		try:
			import bs4
		except ImportError:
			bs4_mod = types.ModuleType("bs4")
			bs4_mod.BeautifulSoup = object
			sys.modules["bs4"] = bs4_mod
	for name in (
		"frappe.core",
		"frappe.core.api",
		"frappe.core.doctype",
		"frappe.core.doctype.user_permission",
	):
		pkg = types.ModuleType(name)
		pkg.__path__ = []
		sys.modules[name] = pkg
	sys.modules["frappe.core.api.file"] = file_api_mod
	sys.modules["frappe.core.doctype.user_permission.user_permission"] = up_mod

	repo_root = str(Path(__file__).resolve().parents[2])
	if repo_root not in sys.path:
		sys.path.insert(0, repo_root)
	# Keep bench-free imports light: crm.api.__init__ pulls optional deps like phonenumbers/bs4.
	api_pkg = types.ModuleType("crm.api")
	api_pkg.__path__ = [str(Path(repo_root) / "crm" / "api")]
	sys.modules.setdefault("crm.api", api_pkg)
	return True


IS_STUB = _ensure_frappe_stub()

import frappe

from crm import hooks as crm_hooks
from crm import resultados_cards
from crm.resultados_sales import (
	cards,
	controls,
	credit_revenue,
	data,
	document_view,
	documents,
	items,
	scope,
	service,
	ticket_margin,
)

ALL_22_SALES_CARDS = (
	"ventas",
	"tickets",
	"ticket_promedio",
	"promedio_diario",
	"tendencia",
	"meta",
	"margen",
	"descuentos",
	"devoluciones",
	"cancelaciones",
	"efectivo",
	"clientes",
	"por_cobrar",
	"credito",
	"tiendas",
	"mix_grupos",
	"top_articulos",
	"vendedores",
	"formas_pago",
	"por_hora",
	"dia_semana",
	"hora_dia",
)


def _sample_inv(name: str, d: str, total: float, **kw) -> dict:
	row = {
		"name": name,
		"doctype": kw.pop("doctype", "Sales Invoice"),
		"posting_date": d,
		"posting_time": timedelta(hours=kw.pop("hour", 10), minutes=15),
		"grand_total": total,
		"is_return": kw.pop("is_return", 0),
		"pos_profile": kw.pop("pos_profile", "Caja A"),
		"set_warehouse": kw.pop("set_warehouse", None),
		"company": kw.pop("company", "Doco Co"),
		"owner": kw.pop("owner", "ana@example.test"),
		"customer": kw.pop("customer", "Cliente Ana"),
		"customer_name": kw.pop("customer_name", "Cliente Ana"),
	}
	row.update(kw)
	return row


class TestHooksAndGenerationContract(unittest.TestCase):
	def test_all_22_sales_cards_and_hooks_registered_in_crm(self):
		registered = crm_hooks.muelle_resultados_cards
		keys = [p.rsplit(".", 1)[1] for p in registered]
		for card_key in ALL_22_SALES_CARDS:
			self.assertIn(card_key, keys, f"Missing sales card {card_key}")
			self.assertTrue(callable(getattr(resultados_cards, card_key)), card_key)
		self.assertIn("tratos", keys)
		self.assertIn("encuestas", keys)
		self.assertEqual(crm_hooks.muelle_resultados_scope, ["crm.resultados_cards.scope"])
		self.assertEqual(crm_hooks.muelle_resultados_documents, ["crm.resultados_cards.documents"])
		self.assertEqual(crm_hooks.muelle_resultados_document, ["crm.resultados_cards.document"])

	def test_generation_key_and_doc_events_preserved(self):
		from crm.api import resultados as resultados_api

		self.assertEqual(cards.GEN_KEY, "resultados:gen")
		self.assertEqual(resultados_cards.GEN_KEY, "resultados:gen")
		self.assertEqual(resultados_api.GEN_KEY, "resultados:gen")
		for dt in ("Sales Invoice", "POS Invoice", "POS Closing Shift"):
			for ev in ("on_submit", "on_cancel"):
				handlers = crm_hooks.doc_events[dt][ev]
				handlers = [handlers] if isinstance(handlers, str) else handlers
				self.assertIn("crm.resultados_cards.bump_generation", handlers, (dt, ev))

	def test_bump_generation_uses_after_commit_and_resultados_gen_key(self):
		from types import SimpleNamespace

		before = cards.generation()
		callbacks = []
		with patch.object(frappe.db, "after_commit", SimpleNamespace(add=callbacks.append)):
			cards.bump_generation()
		self.assertEqual(cards.generation(), before)
		self.assertEqual(len(callbacks), 1)
		callbacks[0]()
		self.assertEqual(cards.generation(), before + 1)


class TestPureMathsAndWindows(unittest.TestCase):
	def test_window_and_board_args_and_lens_query(self):
		self.assertEqual(cards.window("hoy", "2026-10-14"), ("2026-10-14", "2026-10-14"))
		self.assertEqual(cards.window("ayer", "2026-10-01"), ("2026-09-30", "2026-09-30"))
		self.assertEqual(cards.window("semana", "2026-10-14"), ("2026-10-12", "2026-10-14"))
		self.assertEqual(cards.window("mes", "2026-10-14"), ("2026-10-01", "2026-10-14"))
		self.assertEqual(cards.window("mes_anterior", "2026-03-14"), ("2026-02-01", "2026-02-28"))
		self.assertEqual(
			cards.window("rango", "2026-10-14", "2026-10-09", "2026-09-20"),
			("2026-09-20", "2026-10-09"),
		)
		args = cards.board_args(
			{"periodo": "hoy", "compara": "anio", "tienda": "T1", "empresa": "C1"}, today="2026-10-14"
		)
		self.assertEqual(
			args,
			{
				"date_from": "2026-10-14",
				"date_to": "2026-10-14",
				"compare": "last_year",
				"shop": "T1",
				"company": "C1",
			},
		)
		self.assertEqual(
			cards.lens_query({"periodo": "rango", "desde": "2026-09-01", "hasta": "2026-09-30"}, "ventas"),
			{"tipo": "ventas", "periodo": "rango", "desde": "2026-09-01", "hasta": "2026-09-30"},
		)

	def test_credit_revenue_and_ticket_margin(self):
		inv = {
			"is_financed": 1,
			"is_return": 0,
			"grand_total": 469,
			"customer_offered_price": 3900,
			"enganche": 469,
			"expected_settlement": 3041,
		}
		self.assertEqual(credit_revenue.provider_share(inv), 3041.0)
		self.assertEqual(credit_revenue.provider_share({"is_financed": 0, "grand_total": 100}), 0.0)
		self.assertIsNone(credit_revenue.provider_share({"is_financed": 1, "grand_total": 300}))
		lines = [
			{"qty": 1, "amount": 540, "base_net_amount": 465.52, "incoming_rate": 3000, "mercado_financed": 1}
		]
		tm = ticket_margin.ticket_margin(lines, inv)
		self.assertEqual(tm["provider"], 3041.0)
		self.assertFalse(tm["credit_unknown"])
		self.assertEqual(len(tm["lines"]), 1)
		self.assertGreater(tm["margin"], 0)

	def test_controls_and_items_aggregation(self):
		period = service.resolve_period("2026-10-01", "2026-10-15", today="2026-10-15")
		prev = service.comparison_period(period, "previous")
		self.assertEqual((prev["from"], prev["to"]), ("2026-09-16", "2026-09-30"))
		target = controls.build_target(period, 50000.0, {"S1": 100000.0, "S2": 0.0}, today="2026-10-15")
		self.assertEqual(target["attained_pct"], 50.0)
		self.assertEqual(target["shops_with_target"], 1)
		self.assertEqual(target["shops_total"], 2)

		agg_items = items.aggregate_items(
			[
				{
					"parent": "SINV-1",
					"item_code": "ITEM-1",
					"item_name": "Phone",
					"item_group": "Phones",
					"qty": 2,
					"amount": 2000,
					"base_net_amount": 1724.14,
					"incoming_rate": 600,
					"discount_amount": 50,
					"distributed_discount_amount": 0,
				},
				{
					"parent": "SINV-1",
					"item_code": "ITEM-LOW",
					"item_name": "Case",
					"item_group": "Accessories",
					"qty": 1,
					"amount": 100,
					"base_net_amount": 86.21,
					"incoming_rate": 120,
					"discount_amount": 0,
					"distributed_discount_amount": 0,
				},
			],
			{"SINV-1"},
			set(),
		)
		self.assertEqual(agg_items["discount"]["value"], 100.0)
		self.assertEqual(len(agg_items["margin"]["negatives"]), 1)
		self.assertEqual(agg_items["margin"]["negatives"][0]["item_code"], "ITEM-LOW")

	def test_hhmm_formats_time_values(self):
		self.assertEqual(service.hhmm(timedelta(hours=16, minutes=23, seconds=5)), "16:23")
		self.assertEqual(service.hhmm("9:05:00.000"), "09:05")
		self.assertEqual(service.hhmm(None), "")
		self.assertEqual(service.hhmm("junk"), "")


class TestAll22CardsWithoutMercadoSaaS(unittest.TestCase):
	"""End-to-end tests for a native SaaS tenant with ZERO Mercado installed."""

	def setUp(self):
		frappe.local._resultados_cards = None
		frappe.local._resultados_sales_ctx = None
		self.prev_user = frappe.session.user
		frappe.session.user = "Administrator"

	def tearDown(self):
		frappe.session.user = self.prev_user
		frappe.local._resultados_cards = None
		frappe.local._resultados_sales_ctx = None

	def _saas_patches(
		self, shops, invoices, item_rows, *, credit_on=False, cost_hidden=False, money_hidden=False
	):
		profiles = [
			{"parent": s["name"], "pos_profile": p} for s in shops for p in (s.get("pos_profiles") or ())
		]
		return [
			patch.object(scope, "mercado_installed", return_value=False),
			patch.object(scope, "mercado_shops_active", return_value=False),
			patch.object(scope, "scoped_shops", return_value=shops),
			patch.object(data, "scoped_shops", return_value=shops),
			patch.object(data, "profile_rows", return_value=profiles),
			patch.object(data, "invoice_rows", return_value=invoices),
			patch.object(data, "cancelled_rows", return_value=[_sample_inv("SINV-C1", "2026-10-14", 150.0)]),
			patch.object(data, "item_rows", return_value=item_rows),
			patch.object(
				data,
				"payment_rows",
				return_value=[{"parent": invoices[0]["name"], "mode_of_payment": "Cash", "amount": 500.0}],
			),
			patch.object(
				data,
				"ar_snapshot",
				return_value={"outstanding": 800.0, "count": 2, "overdue": 300.0, "overdue_count": 1},
			),
			patch.object(
				data,
				"closing_shift_rows",
				return_value=[{"name": "PCS-1", "pos_profile": "Caja A", "difference": -12.5}],
			),
			patch.object(data, "flagged_cash_counts", return_value=0),
			patch.object(data, "profile_customers", return_value={"Público en general"}),
			patch.object(data, "customers_created", return_value={"Cliente Ana"}),
			patch.object(data, "user_names", return_value={"ana@example.test": "Ana Lopez"}),
			patch.object(cards, "_credit_enabled", return_value=credit_on),
			patch("crm.api.money.hidden", return_value=money_hidden),
			patch("crm.api.costs.hidden", return_value=cost_hidden),
			patch.object(
				frappe.db,
				"exists",
				side_effect=lambda dt, *a, **kw: dt in ("DocType", "POS Closing Shift", "Report"),
			),
			patch.object(frappe, "has_permission", return_value=True),
			patch.object(frappe, "get_installed_apps", return_value=["frappe", "erpnext", "crm", "doco"]),
		]

	def test_all_22_cards_work_without_mercado_and_share_one_board_fetch(self):
		shops = [
			{
				"name": "STORE-1",
				"shop_name": "Sucursal Norte",
				"company": "Doco Co",
				"default_warehouse": "WH-N",
				"warehouses": ["WH-N"],
				"pos_profiles": ["Caja A"],
				"monthly_sales_target": 100000.0,
				"is_company_fallback": False,
			},
			{
				"name": "STORE-2",
				"shop_name": "Sucursal Sur",
				"company": "Doco Co",
				"default_warehouse": "WH-S",
				"warehouses": ["WH-S"],
				"pos_profiles": ["Caja B"],
				"monthly_sales_target": 50000.0,
				"is_company_fallback": False,
			},
		]
		invoices = [
			_sample_inv("SINV-1", "2026-10-14", 500.0, pos_profile="Caja A", hour=10),
			_sample_inv("POS-1", "2026-10-14", 350.0, pos_profile="Caja B", doctype="POS Invoice", hour=15),
			_sample_inv(
				"SINV-CR1",
				"2026-10-14",
				469.0,
				pos_profile="Caja A",
				is_financed=1,
				credit_provider="PayJoy",
				customer_offered_price=3900.0,
				enganche=469.0,
				expected_settlement=3041.0,
			),
			_sample_inv("SINV-RET", "2026-10-13", -50.0, pos_profile="Caja A", is_return=1),
		]
		item_rows = [
			{
				"parent": "SINV-1",
				"item_code": "ITEM-1",
				"item_name": "Cargador",
				"item_group": "Accesorios",
				"qty": 2,
				"amount": 500.0,
				"base_net_amount": 431.03,
				"incoming_rate": 120.0,
				"discount_amount": 10.0,
				"distributed_discount_amount": 0.0,
			},
			{
				"parent": "POS-1",
				"item_code": "ITEM-2",
				"item_name": "Cable",
				"item_group": "Accesorios",
				"qty": 1,
				"amount": 350.0,
				"base_net_amount": 301.72,
				"incoming_rate": 100.0,
				"discount_amount": 0.0,
				"distributed_discount_amount": 0.0,
			},
			{
				"parent": "SINV-CR1",
				"item_code": "PHONE-1",
				"item_name": "Telefono",
				"item_group": "Equipos",
				"qty": 1,
				"amount": 469.0,
				"base_net_amount": 404.31,
				"incoming_rate": 2100.0,
				"discount_amount": 0.0,
				"distributed_discount_amount": 0.0,
				"mercado_financed": 1,
			},
		]
		patches = self._saas_patches(shops, invoices, item_rows, credit_on=True)
		ctx = {"user": "Administrator", "periodo": "mes", "compara": "anterior"}
		with patch.object(cards, "window", return_value=("2026-10-01", "2026-10-14")):
			for p in patches:
				p.start()
			try:
				out = {}
				for key in ALL_22_SALES_CARDS:
					out[key] = getattr(resultados_cards, key)(ctx)
				# All 22 cards returned a non-None, unblocked payload!
				for key in ALL_22_SALES_CARDS:
					self.assertIsNotNone(out[key], f"Card {key} returned None")
					self.assertNotIn("blocked_reason", out[key], f"Card {key} was unexpectedly blocked")
					self.assertEqual(out[key]["key"], key)
				# Verify POS Invoice + Sales Invoice + credit provider share are all included!
				# Charged = 500 + 350 + 469 - 50 = 1269; provider share = 3041; total = 4310
				self.assertEqual(out["ventas"]["charged"]["value"], 1269.0)
				self.assertEqual(out["ventas"]["value"], 4310.0)
				self.assertEqual(out["credito"]["value"], 3041.0)
				self.assertEqual(out["meta"]["drill"]["href"], "/crm/tiendas")
				self.assertEqual(out["meta"]["facts"][0]["value"], 150000.0)
				self.assertEqual(len(out["tiendas"]["chart"]["rows"]), 2)
				self.assertEqual(out["efectivo"]["value"], -12.5)
				self.assertEqual(out["por_cobrar"]["value"], 800.0)
				self.assertGreater(out["margen"]["value"], 0)
				# Per-request query deduplication: invoice_rows called ONCE for all 22 cards!
				self.assertEqual(data.invoice_rows.call_count, 1)
				# Scope reuses the cached all_shops_rows!
				sc = resultados_cards.scope(ctx)
				self.assertEqual(sc["companies"], ["Doco Co"])
				self.assertEqual([s["name"] for s in sc["shops"]], ["STORE-1", "STORE-2"])
				self.assertEqual(data.scoped_shops.call_count, 1)
			finally:
				for p in reversed(patches):
					p.stop()

	def test_pure_company_fallback_without_mercado_or_pos_stores(self):
		"""A brand-new SaaS tenant with only Company and Sales Invoices gets full sales cards."""
		stored = json.dumps({"Acme SA": {"monthly_sales_target": 75000}})
		with (
			patch.object(scope, "mercado_installed", return_value=False),
			patch.object(scope, "mercado_shops_active", return_value=False),
			patch.object(scope, "company_scope", return_value=None),
			patch.object(scope, "_native_stores_via_doco", return_value=None),
			patch.object(frappe.db, "get_default", return_value=stored),
			patch.object(frappe.db, "exists", return_value=False),
			patch.object(
				frappe,
				"get_all",
				return_value=[frappe._dict(name="Acme SA", company_name="Acme SA")],
			),
		):
			rows = scope.scoped_shops("Administrator", None)
			self.assertEqual(len(rows), 1)
			self.assertEqual(rows[0]["company"], "Acme SA")
			self.assertEqual(rows[0]["monthly_sales_target"], 75000.0)
			self.assertTrue(rows[0]["is_company_fallback"])
			# Scope hides redundant single-company shop picker while returning companies.
			with patch.object(data, "scoped_shops", return_value=rows):
				sc = cards.scope({"user": "Administrator"})
			self.assertEqual(sc["companies"], ["Acme SA"])
			self.assertEqual(sc["shops"], [])

	def test_mercado_active_mode_delegates_to_mercado_scope(self):
		"""When Mercado is installed and shops_enabled() is True, Mercado Shop scoping is used."""
		fake_mercado_shops = [
			{
				"name": "TIENDA-A",
				"shop_name": "Tienda Centro",
				"company": "Doco Co",
				"default_warehouse": "WH-A",
				"monthly_sales_target": 200000.0,
			}
		]
		fake_get_attr_map = {
			"mercado.services.scope.shops_enabled": lambda: True,
			"mercado.services.scope.get_user_shops": lambda u: ["TIENDA-A"],
			"mercado.services.data_scope.invoice_condition": lambda table, user, shops=None: (
				"si.pos_profile IN ('Caja A')"
			),
		}
		with (
			patch.object(scope, "mercado_installed", return_value=True),
			patch.object(frappe.db, "exists", side_effect=lambda dt, *a, **kw: dt == "DocType"),
			patch.object(frappe, "get_attr", side_effect=fake_get_attr_map.__getitem__),
			patch.object(scope, "company_scope", return_value=None),
			patch.object(frappe, "get_all", return_value=fake_mercado_shops),
		):
			self.assertTrue(scope.mercado_shops_active())
			rows = scope.scoped_shops("supervisor@example.test")
			self.assertEqual([r["name"] for r in rows], ["TIENDA-A"])
			# Requesting another shop is strictly refused.
			with self.assertRaises(frappe.PermissionError):
				scope.scoped_shops("supervisor@example.test", shop="TIENDA-B")
			cond = scope.invoice_condition("si", "supervisor@example.test", shops=["TIENDA-A"])
			self.assertEqual(cond, "si.pos_profile IN ('Caja A')")

	def test_doco_tiendas_active_mode_works_without_mercado(self):
		"""When doco owns shops (no mercado installed), Resultados prefers doco.tiendas.*."""
		fake_shops = [
			{
				"name": "TIENDA-A",
				"shop_name": "Tienda Centro",
				"company": "Doco Co",
				"default_warehouse": "WH-A",
				"monthly_sales_target": 200000.0,
			}
		]
		fake_get_attr_map = {
			"doco.tiendas.scope.shops_enabled": lambda: True,
			"doco.tiendas.scope.get_user_shops": lambda u: ["TIENDA-A"],
			"doco.tiendas.scope.get_session_shop": lambda u: "TIENDA-A",
			"doco.tiendas.data_scope.invoice_condition": lambda table, user, shops=None: (
				"si.pos_profile IN ('Caja A')"
			),
		}
		with (
			patch.object(scope, "_installed_apps", return_value={"frappe", "erpnext", "crm", "doco"}),
			patch.object(frappe.db, "exists", side_effect=lambda dt, *a, **kw: dt == "DocType"),
			patch.object(frappe, "get_attr", side_effect=fake_get_attr_map.__getitem__),
			patch.object(scope, "company_scope", return_value=None),
			patch.object(frappe, "get_all", return_value=fake_shops),
		):
			self.assertTrue(scope.mercado_shops_active())
			self.assertEqual(scope.session_shop("supervisor@example.test"), "TIENDA-A")
			rows = scope.scoped_shops("supervisor@example.test")
			self.assertEqual([r["name"] for r in rows], ["TIENDA-A"])
			cond = scope.invoice_condition("si", "supervisor@example.test", shops=["TIENDA-A"])
			self.assertEqual(cond, "si.pos_profile IN ('Caja A')")


class TestVisibilityAndPermissionGates(unittest.TestCase):
	def setUp(self):
		frappe.local._resultados_cards = None
		self.prev_user = frappe.session.user
		frappe.session.user = "Administrator"

	def tearDown(self):
		frappe.session.user = self.prev_user
		frappe.local._resultados_cards = None

	def test_muelle_money_hidden_blocks_sales_cash_and_margin(self):
		with patch("crm.api.money.hidden", return_value=True):
			self.assertIsNotNone(cards.sales_reason("manager@example.test"))
			self.assertIsNotNone(cards.cash_reason("manager@example.test"))
			self.assertFalse(service.margin_visible("manager@example.test"))
			v = cards.ventas({"user": "manager@example.test", "periodo": "mes"})
			self.assertTrue(v["blocked_reason"])
			self.assertNotIn("value", v)

	def test_muelle_cost_hidden_blocks_margin_and_strips_document_cost_fields(self):
		with (
			patch("crm.api.money.hidden", return_value=False),
			patch("crm.api.costs.hidden", return_value=True),
		):
			self.assertFalse(service.margin_visible("manager@example.test"))
			self.assertIsNotNone(cards.margin_reason("manager@example.test"))

		# Verify strip_margin removes every margin & provider settlement field.
		payload = {
			"kpis": {
				"margin": {"value": 100, "pct": 25.0},
				"credit": {
					"provider": 3041.0,
					"prev_provider": 0.0,
					"rows": [{"name": "S1", "pays": 3041.0}],
				},
			},
			"by_group": [{"item_group": "Phones", "amount": 500, "margin": 100, "margin_pct": 20.0}],
			"margin_visible": True,
		}
		stripped = service.strip_margin(payload)
		self.assertFalse(stripped["margin_visible"])
		self.assertNotIn("margin", stripped["kpis"])
		self.assertNotIn("provider", stripped["kpis"]["credit"])
		self.assertNotIn("pays", stripped["kpis"]["credit"]["rows"][0])
		self.assertNotIn("margin", stripped["by_group"][0])
		self.assertNotIn("margin_pct", stripped["by_group"][0])

		# Verify document_view strips valuation/cost fields when costs.hidden() is True.
		class _FakeMeta:
			def has_field(self, f):
				return True

			def get_field(self, f):
				return frappe._dict(options="Sales Invoice Item")

			def get_table_fields(self):
				return []

		class _FakeDoc:
			doctype = "Sales Invoice"
			name = "SINV-1"
			docstatus = 1
			owner = "Administrator"
			creation = "2026-10-14 10:00:00"
			meta = _FakeMeta()

			def check_permission(self, ptype):
				return True

			def apply_fieldlevel_read_permissions(self):
				return None

			def get(self, key):
				if key == "items":
					return [
						frappe._dict(
							item_code="A",
							item_name="Item A",
							qty=1,
							rate=200,
							amount=200,
							valuation_rate=95,
							current_valuation_rate=95,
						)
					]
				if key in ("payments", "payment_reconciliation", "taxes", "sales_team"):
					return []
				return None

		with (
			patch.object(frappe.db, "exists", return_value=True),
			patch.object(frappe, "get_doc", return_value=_FakeDoc()),
			patch.object(frappe, "get_meta", return_value=_FakeMeta()),
			patch("crm.api.costs.hidden", return_value=True),
			patch("crm.api.costs.strip"),
		):
			summary = document_view.get_summary("Sales Invoice", "SINV-1")
		self.assertEqual(summary["items"][0]["rate"], 200)
		self.assertNotIn("valuation_rate", summary["items"][0])
		self.assertNotIn("current_valuation_rate", summary["items"][0])

	def test_cashier_blocked_on_all_sales_cards_and_documents(self):
		with (
			patch("crm.api.money.hidden", return_value=False),
			patch.object(frappe, "has_permission", return_value=True),
			patch.object(frappe, "get_roles", return_value=["Sales User"]),
		):
			reason = cards.sales_reason("cashier@example.test")
			self.assertTrue(reason)
			card = cards.ventas({"user": "cashier@example.test", "periodo": "mes"})
			self.assertTrue(card["blocked_reason"])
			self.assertNotIn("value", card)
			self.assertIsNone(cards.margen({"user": "cashier@example.test", "periodo": "mes"}))
			with self.assertRaises(frappe.PermissionError):
				cards.documents({"user": "cashier@example.test", "tipo": "ventas", "periodo": "mes"})

	def test_company_user_permission_blocks_outside_company(self):
		with (
			patch.object(scope, "company_scope", return_value={"Allowed Co"}),
			patch.object(scope, "mercado_shops_active", return_value=False),
		):
			with self.assertRaises(frappe.PermissionError):
				scope.scoped_shops("manager@example.test", shop=None, company="Forbidden Co")

	def test_document_refuses_disallowed_doctype(self):
		with self.assertRaises(frappe.PermissionError):
			cards.document("User", "Administrator")

	def test_documents_list_returns_sales_and_credit_rows(self):
		shops = [
			{
				"name": "STORE-1",
				"shop_name": "Tienda 1",
				"company": "Doco Co",
				"default_warehouse": "WH-1",
				"pos_profiles": ["Caja A"],
			}
		]
		inv = _sample_inv(
			"SINV-10",
			"2026-10-14",
			469.0,
			pos_profile="Caja A",
			is_financed=1,
			credit_provider="PayJoy",
			customer_offered_price=3900.0,
			enganche=469.0,
			expected_settlement=3041.0,
		)
		detail = [
			{
				"name": "SINV-10",
				"customer": "Cliente Ana",
				"customer_name": "Cliente Ana",
				"grand_total": 469.0,
				"posting_date": "2026-10-14",
				"posting_time": timedelta(hours=14, minutes=5),
				"owner": "ana@example.test",
				"status": "Paid",
				"outstanding_amount": 0.0,
				"is_pos": 1,
			}
		]
		fake_meta = frappe._dict(has_field=lambda f: f != "crm_deal")
		with (
			patch.object(data, "scoped_shops", return_value=shops),
			patch.object(data, "profile_rows", return_value=[{"parent": "STORE-1", "pos_profile": "Caja A"}]),
			patch.object(data, "invoice_rows", return_value=[inv]),
			patch.object(documents, "_readable", return_value={"SINV-10"}),
			patch.object(frappe, "get_meta", return_value=fake_meta),
			patch.object(frappe, "get_all", return_value=detail),
			patch.object(
				documents.sale_lines,
				"item_previews",
				return_value={
					"SINV-10": {"count": 1, "items": [{"item_code": "P1", "item_name": "Phone", "qty": 1.0}]}
				},
			),
			patch.object(
				documents.sale_lines,
				"payments",
				return_value={"SINV-10": [{"mode": "Cash", "amount": 469.0}]},
			),
			patch.object(documents, "margin_visible", return_value=True),
		):
			out = documents.period_documents(
				"Administrator", "credit", "2026-10-01", "2026-10-14", "STORE-1", all_shops=True
			)
		self.assertEqual(len(out["rows"]), 1)
		row = out["rows"][0]
		self.assertEqual(row["doctype"], "Sales Invoice")
		self.assertEqual(row["posting_time"], "14:05")
		self.assertEqual(row["credit"]["provider"], "PayJoy")
		self.assertEqual(row["credit"]["pays"], 3041.0)
		self.assertFalse(row["credit"]["missing_price"])

		# Unknown list kind is refused cleanly.
		with self.assertRaises(frappe.ValidationError):
			documents.period_documents("Administrator", "bogus", None, None, None)

	def test_check_mode_never_populates_board_cache(self):
		frappe.local._resultados_cards = None
		with (
			patch.object(cards, "sales_reason", return_value=None),
		):
			self.assertEqual(cards.ventas({"user": "Administrator", "check": 1}), {"key": "ventas"})
		self.assertIsNone(frappe.local._resultados_cards)

	def test_single_card_lite_path_skips_heavy_queries_and_matches_full_ventas(self):
		shops = [
			{
				"name": "STORE-1",
				"shop_name": "Sucursal Norte",
				"company": "Doco Co",
				"default_warehouse": "WH-N",
				"pos_profiles": ["Caja A"],
				"monthly_sales_target": 0.0,
			}
		]
		invoices = [_sample_inv("SINV-1", "2026-10-14", 310.0, pos_profile="Caja A")]
		item_rows = [
			{
				"parent": "SINV-1",
				"item_code": "ITEM-1",
				"item_name": "Cargador",
				"item_group": "Accesorios",
				"qty": 1,
				"amount": 310.0,
				"base_net_amount": 267.24,
				"incoming_rate": 100.0,
				"discount_amount": 0.0,
				"distributed_discount_amount": 0.0,
			}
		]
		ctx = {"user": "Administrator", "periodo": "hoy", "compara": "anterior"}
		base_patches = [
			patch.object(scope, "mercado_installed", return_value=False),
			patch.object(scope, "mercado_shops_active", return_value=False),
			patch.object(scope, "scoped_shops", return_value=shops),
			patch.object(data, "scoped_shops", return_value=shops),
			patch.object(data, "profile_rows", return_value=[{"parent": "STORE-1", "pos_profile": "Caja A"}]),
			patch.object(data, "invoice_rows", return_value=invoices),
			patch.object(data, "cancelled_rows", return_value=[]),
			patch.object(data, "item_rows", return_value=item_rows),
			patch.object(cards, "window", return_value=("2026-10-14", "2026-10-14")),
			patch("crm.api.money.hidden", return_value=False),
			patch("crm.api.costs.hidden", return_value=False),
			patch.object(frappe, "has_permission", return_value=True),
		]
		for p in base_patches:
			p.start()
		try:
			frappe.local._resultados_cards = None
			with (
				patch.object(
					data,
					"ar_snapshot",
					return_value={"outstanding": 0, "count": 0, "overdue": 0, "overdue_count": 0},
				),
				patch.object(data, "closing_shift_rows", return_value=[]),
				patch.object(data, "flagged_cash_counts", return_value=0),
				patch.object(data, "payment_rows", return_value=[]),
				patch.object(data, "profile_customers", return_value=set()),
				patch.object(data, "customers_created", return_value=set()),
				patch.object(data, "user_names", return_value={}),
			):
				full = cards.ventas(ctx)
			frappe.local._resultados_cards = None
			with (
				patch.object(
					data, "ar_snapshot", side_effect=AssertionError("ar_snapshot should be skipped")
				),
				patch.object(
					data,
					"closing_shift_rows",
					side_effect=AssertionError("closing_shift_rows should be skipped"),
				),
				patch.object(
					data,
					"flagged_cash_counts",
					side_effect=AssertionError("flagged_cash_counts should be skipped"),
				),
				patch.object(
					data, "payment_rows", side_effect=AssertionError("payment_rows should be skipped")
				),
				patch.object(
					data,
					"customers_created",
					side_effect=AssertionError("customers_created should be skipped"),
				),
				patch.object(data, "user_names", side_effect=AssertionError("user_names should be skipped")),
			):
				lite = cards.ventas({**ctx, "single_card": True})
			self.assertEqual(lite, full)
		finally:
			for p in reversed(base_patches):
				p.stop()

	def test_native_sql_omits_absent_mercado_custom_columns(self):
		captured_sql = []
		bare_meta = frappe._dict(
			get_valid_columns=lambda: ["name", "posting_date", "grand_total", "item_code"],
			has_field=lambda f: False,
		)
		with (
			patch.object(scope, "mercado_shops_active", return_value=False),
			patch.object(scope, "invoice_condition", return_value="1=1"),
			patch.object(data, "_pos_invoice_enabled", return_value=False),
			patch.object(frappe, "get_meta", return_value=bare_meta),
			patch.object(frappe.db, "sql", side_effect=lambda q, *a, **kw: captured_sql.append(q) or []),
		):
			data.invoice_rows(["Acme SA"], "2026-10-01", "2026-10-14")
			data.item_rows(["SINV-1"])
		self.assertEqual(len(captured_sql), 2)
		self.assertNotIn("is_financed", captured_sql[0])
		self.assertNotIn("credit_provider", captured_sql[0])
		self.assertNotIn("mercado_financed", captured_sql[1])

	def test_gross_profit_report_gates_margin_without_mercado(self):
		allowed_report = frappe._dict(is_permitted=lambda: True, disabled=0, roles=[])
		denied_report = frappe._dict(is_permitted=lambda: False, disabled=0, roles=[])
		with (
			patch("crm.api.money.hidden", return_value=False),
			patch("crm.api.costs.hidden", return_value=False),
			patch.object(scope, "mercado_installed", return_value=False),
			patch.object(frappe.db, "exists", return_value=True),
		):
			frappe.session.user = "accounts@example.test"
			with patch.object(frappe, "get_cached_doc", return_value=allowed_report):
				self.assertTrue(service.margin_visible("accounts@example.test"))
			frappe.session.user = "salesmgr@example.test"
			with patch.object(frappe, "get_cached_doc", return_value=denied_report):
				self.assertFalse(service.margin_visible("salesmgr@example.test"))


if __name__ == "__main__":
	unittest.main()
