# ci: shell-apis
"""Tests for the multi-RFC accountant portfolio API and prioritization helpers."""

from __future__ import annotations

import importlib.util
import json
from datetime import date
from pathlib import Path
from types import SimpleNamespace
from unittest import TestCase, skipUnless
from unittest.mock import MagicMock, patch


def _load_cartera():
	try:
		from crm.api import cartera as mod

		return mod
	except ImportError:
		path = Path(__file__).resolve().parents[1] / "api" / "cartera.py"
		spec = importlib.util.spec_from_file_location("crm_cartera_standalone", path)
		mod = importlib.util.module_from_spec(spec)
		spec.loader.exec_module(mod)
		return mod


cartera = _load_cartera()

try:
	import frappe
	from frappe.tests import IntegrationTestCase

	HAS_SITE = True
except ImportError:  # bench-free run
	HAS_SITE = False
	IntegrationTestCase = TestCase


class _StubPermissionError(Exception):
	pass


class _StubValidationError(Exception):
	pass


class _StubDoesNotExistError(Exception):
	pass


def _make_stub_frappe(user="contador@despacho.mx", roles=("Contador",), perms=None, exists=None):
	perms = perms or {}
	exists = exists or {}

	def _throw(msg, exc=Exception):
		raise exc(msg)

	return SimpleNamespace(
		session=SimpleNamespace(user=user),
		PermissionError=_StubPermissionError,
		ValidationError=_StubValidationError,
		DoesNotExistError=_StubDoesNotExistError,
		throw=_throw,
		get_roles=MagicMock(return_value=list(roles)),
		has_permission=MagicMock(side_effect=lambda dt, ptype="read", doc=None: perms.get(dt, True)),
		get_list=MagicMock(return_value=[]),
		get_hooks=MagicMock(return_value=[]),
		get_meta=MagicMock(return_value=SimpleNamespace(has_field=lambda field: field == "acc_frozen_upto")),
		db=SimpleNamespace(
			exists=MagicMock(side_effect=lambda _dt, name: exists.get(name, True)),
			get_single_value=MagicMock(return_value=None),
			get_value=MagicMock(return_value=None),
		),
	)


class TestCarteraPureLogic(TestCase):
	def test_compute_open_period_days(self):
		as_of = date(2026, 6, 20)
		self.assertEqual(cartera.compute_open_period_days("2026-05-01", as_of=as_of), 50)
		self.assertEqual(cartera.compute_open_period_days("2026-06-25", as_of=as_of), 0)
		self.assertIsNone(cartera.compute_open_period_days(None, as_of=as_of))

	def test_classify_status_urgente_atencion_and_al_dia(self):
		urgente = cartera.classify_empresa_status(
			unreconciled_bank_count=30,
			draft_invoices_count=3,
			open_period_days=50,
		)
		self.assertEqual(urgente["status"], "urgente")
		self.assertTrue(urgente["period_needs_close"])
		self.assertGreaterEqual(urgente["urgency_score"], 50)
		self.assertTrue(any("30 movimientos" in r for r in urgente["reasons"]))

		atencion = cartera.classify_empresa_status(
			unreconciled_bank_count=4,
			draft_invoices_count=1,
			open_period_days=10,
		)
		self.assertEqual(atencion["status"], "atencion")
		self.assertFalse(atencion["period_needs_close"])

		al_dia = cartera.classify_empresa_status(
			unreconciled_bank_count=0,
			draft_invoices_count=0,
			open_period_days=5,
		)
		self.assertEqual(al_dia["status"], "al_dia")
		self.assertEqual(al_dia["urgency_score"], 0)
		self.assertEqual(al_dia["reasons"], [])

	def test_missing_period_lock_flags_attention_and_needs_close(self):
		verdict = cartera.classify_empresa_status(
			unreconciled_bank_count=0,
			draft_invoices_count=0,
			open_period_days=None,
			has_period_lock=False,
		)
		self.assertEqual(verdict["status"], "atencion")
		self.assertTrue(verdict["period_needs_close"])
		self.assertIn("Sin cierre de periodo registrado", verdict["reasons"])

	def test_subscription_and_fiscal_thresholds(self):
		past_due = cartera.classify_empresa_status(subscription_health="past_due", open_period_days=2)
		self.assertEqual(past_due["status"], "urgente")
		self.assertTrue(any("Suscripción" in r for r in past_due["reasons"]))

		trial = cartera.classify_empresa_status(subscription_health="trial", open_period_days=2)
		self.assertEqual(trial["status"], "atencion")

		overdue_decl = cartera.classify_empresa_status(overdue_fiscal_declarations=1, open_period_days=2)
		self.assertEqual(overdue_decl["status"], "urgente")

	def test_build_cartera_links_local_and_external(self):
		local = cartera.build_cartera_links("Comercial Norte SA")
		self.assertEqual(local["bancos"], "/bancos?empresa=Comercial+Norte+SA")
		self.assertEqual(local["estados"], "/bancos/estados?empresa=Comercial+Norte+SA")
		self.assertEqual(local["cierre"], "/bancos/cierre?empresa=Comercial+Norte+SA")
		self.assertEqual(local["polizas"], "/bancos/polizas?empresa=Comercial+Norte+SA")

		ext = cartera.build_cartera_links("Taller Sur", tenant_url="https://sur.muelle.mx/")
		self.assertEqual(ext["bancos"], "https://sur.muelle.mx/crm/bancos?empresa=Taller+Sur")
		self.assertEqual(ext["estados"], "https://sur.muelle.mx/crm/bancos/estados?empresa=Taller+Sur")
		self.assertEqual(ext["cierre"], "https://sur.muelle.mx/crm/bancos/cierre?empresa=Taller+Sur")
		self.assertEqual(ext["polizas"], "https://sur.muelle.mx/crm/bancos/polizas?empresa=Taller+Sur")

	def test_aggregate_merges_local_and_boat_rows_and_sorts_by_urgency(self):
		as_of = date(2026, 6, 15)
		local = [
			{
				"company": "Alfa SA",
				"company_name": "Alfa Comercial SA",
				"rfc": "aco200101abc",
				"unreconciled_bank_count": 0,
				"draft_invoices_count": 0,
				"accounts_frozen_upto": "2026-06-10",
				"open_ar_total": 12000,
				"open_ap_total": 4500,
			},
			{
				"company": "Beta SA",
				"company_name": "Beta Servicios SA",
				"rfc": "BSE190202XYZ",
				"unreconciled_bank_count": 32,
				"draft_invoices_count": 4,
				"accounts_frozen_upto": "2026-04-01",
				"open_ar_total": 85000,
				"open_ap_total": 22000,
			},
		]
		external = [
			{
				"tenant": "gamma.muelle.mx",
				"company": "Gamma Industrial SA",
				"rfc": "GIN210505QWE",
				"unreconciled_bank_count": 6,
				"draft_invoices_count": 1,
				"open_period_days": 20,
				"subscription_health": "active",
			}
		]
		result = cartera.aggregate_cartera(local, external_rows=external, as_of=as_of)
		self.assertEqual(
			[e["company"] for e in result["empresas"]], ["Beta SA", "Gamma Industrial SA", "Alfa SA"]
		)
		self.assertEqual([e["status"] for e in result["empresas"]], ["urgente", "atencion", "al_dia"])
		self.assertEqual(result["kpis"]["empresas_atendidas"], 3)
		self.assertEqual(result["kpis"]["requieren_atencion"], 2)
		self.assertEqual(result["kpis"]["movimientos_sin_explicar"], 38)
		self.assertEqual(result["kpis"]["periodos_por_cerrar"], 1)
		self.assertEqual(result["kpis"]["total_por_cobrar"], 97000.0)
		self.assertEqual(result["kpis"]["total_por_pagar"], 26500.0)
		self.assertEqual(result["counts"], {"todas": 3, "urgente": 1, "atencion": 1, "al_dia": 1})
		self.assertTrue(result["empresas"][1]["external"])
		self.assertIn("https://gamma.muelle.mx/crm/bancos", result["empresas"][1]["links"]["bancos"])

	def test_aggregate_filters_by_estado_and_buscar_while_keeping_portfolio_kpis(self):
		rows = [
			{
				"company": "Roja SA",
				"rfc": "ROJ010101AAA",
				"unreconciled_bank_count": 40,
				"open_period_days": 50,
			},
			{
				"company": "Verde SA",
				"rfc": "VER020202BBB",
				"unreconciled_bank_count": 0,
				"open_period_days": 3,
			},
		]
		only_urgent = cartera.aggregate_cartera(rows, estado="urgente")
		self.assertEqual(len(only_urgent["empresas"]), 1)
		self.assertEqual(only_urgent["empresas"][0]["company"], "Roja SA")
		self.assertEqual(only_urgent["kpis"]["empresas_atendidas"], 2)

		by_rfc = cartera.aggregate_cartera(rows, buscar="ver0202")
		self.assertEqual(len(by_rfc["empresas"]), 1)
		self.assertEqual(by_rfc["empresas"][0]["company"], "Verde SA")


class TestCarteraEndpoints(TestCase):
	def test_rejects_guest_and_non_accountant_roles(self):
		guest_stub = _make_stub_frappe(user="Guest", roles=("Guest",))
		with patch.object(cartera, "frappe", guest_stub):
			with self.assertRaises(_StubPermissionError):
				cartera.resumen_cartera()

		seller_stub = _make_stub_frappe(user="ventas@empresa.mx", roles=("Sales User",))
		with patch.object(cartera, "frappe", seller_stub):
			with self.assertRaises(_StubPermissionError):
				cartera.resumen_cartera()

	def test_refuses_an_accountant_the_owner_keeps_the_money_from(self):
		stub = _make_stub_frappe(user="cp@despacho.mx", roles=("Accounts Manager",))
		rule = SimpleNamespace(hidden=MagicMock(return_value=True), reason=lambda: "no")
		with patch.object(cartera, "frappe", stub), patch.object(cartera, "money", rule):
			with self.assertRaises(_StubPermissionError):
				cartera.resumen_cartera()
			with self.assertRaises(_StubPermissionError):
				cartera.detalle_empresa_cartera("Empresa Uno")
		stub.get_list.assert_not_called()

	def test_a_company_s_own_lock_wins_over_the_site_s(self):
		stub = _make_stub_frappe(user="cp@despacho.mx", roles=("Accounts Manager",))
		stub.db.get_value = MagicMock(return_value=date(2026, 4, 30))
		with patch.object(cartera, "frappe", stub):
			self.assertEqual(cartera._company_lock_date("Empresa Uno", "2026-01-31"), "2026-04-30")
			stub.db.get_value = MagicMock(return_value=None)
			self.assertEqual(cartera._company_lock_date("Empresa Uno", "2026-01-31"), "2026-01-31")

	def test_accepts_all_configured_accountant_roles(self):
		for role in ("Contador", "Contador Externo", "Despacho", "Accounts Manager", "System Manager"):
			stub = _make_stub_frappe(user="cp@despacho.mx", roles=(role,))
			with patch.object(cartera, "frappe", stub):
				result = cartera.resumen_cartera()
			self.assertEqual(result["kpis"]["empresas_atendidas"], 0)

	def test_aggregates_multi_company_metrics_and_external_boat_rows(self):
		stub = _make_stub_frappe(user="cp@despacho.mx", roles=("Accounts Manager",))
		stub.db.get_single_value = MagicMock(return_value="2026-05-01")

		def fake_get_list(doctype, filters=None, fields=None, **kwargs):
			if doctype == "Company":
				return [
					{
						"name": "Empresa Uno",
						"company_name": "Empresa Uno SA",
						"tax_id": "EUN200101AAA",
						"default_currency": "MXN",
					},
					{
						"name": "Empresa Dos",
						"company_name": "Empresa Dos SA",
						"tax_id": "EDO200202BBB",
						"default_currency": "MXN",
					},
				]
			comp = (filters or {}).get("company")
			if doctype == "Bank Transaction":
				return [{"total": 28 if comp == "Empresa Uno" else 0}]
			if doctype == "Sales Invoice":
				if (filters or {}).get("docstatus") == 0:
					return [{"total": 2 if comp == "Empresa Uno" else 0}]
				return [{"total": 15000.0 if comp == "Empresa Uno" else 3000.0}]
			if doctype == "Purchase Invoice":
				if (filters or {}).get("docstatus") == 0:
					return [{"total": 1 if comp == "Empresa Uno" else 0}]
				return [{"total": 5000.0 if comp == "Empresa Uno" else 1000.0}]
			if doctype == "Period Closing Voucher":
				return [{"period_end_date": "2026-06-15"}] if comp == "Empresa Dos" else []
			return []

		stub.get_list = MagicMock(side_effect=fake_get_list)
		external_json = json.dumps(
			[
				{
					"tenant": "externa.muelle.mx",
					"company": "Cliente Externo SA",
					"rfc": "CEX190909ZZZ",
					"unreconciled_bank_count": 5,
					"open_period_days": 10,
				}
			]
		)

		with patch.object(cartera, "frappe", stub):
			result = cartera.resumen_cartera(external_tenants=external_json)

		self.assertEqual(result["kpis"]["empresas_atendidas"], 3)
		self.assertEqual(result["kpis"]["movimientos_sin_explicar"], 33)
		by_company = {e["company"]: e for e in result["empresas"]}
		self.assertEqual(by_company["Empresa Uno"]["status"], "urgente")
		self.assertEqual(by_company["Empresa Uno"]["draft_invoices_count"], 3)
		self.assertEqual(by_company["Cliente Externo SA"]["source"], "boat")
		self.assertEqual(by_company["Empresa Dos"]["accounts_frozen_upto"], "2026-06-15")

	def test_degrades_gracefully_when_optional_accounting_doctypes_absent(self):
		stub = _make_stub_frappe(
			user="cp@despacho.mx",
			roles=("Contador",),
			exists={
				"Company": True,
				"Bank Transaction": False,
				"Sales Invoice": False,
				"Purchase Invoice": False,
				"Period Closing Voucher": False,
				"Accounts Settings": False,
			},
		)
		stub.get_list = MagicMock(
			return_value=[{"name": "Solo CRM SA", "company_name": "Solo CRM SA", "tax_id": "SCR200101AAA"}]
		)
		with patch.object(cartera, "frappe", stub):
			result = cartera.resumen_cartera()
		self.assertEqual(result["kpis"]["empresas_atendidas"], 1)
		self.assertEqual(result["empresas"][0]["unreconciled_bank_count"], 0)
		self.assertEqual(result["empresas"][0]["draft_invoices_count"], 0)

	def test_detalle_empresa_cartera_validates_and_returns_company_details(self):
		stub = _make_stub_frappe(user="cp@despacho.mx", roles=("System Manager",))
		stub.db.get_value = MagicMock(
			return_value={
				"name": "Empresa Uno",
				"company_name": "Empresa Uno SA",
				"tax_id": "EUN200101AAA",
				"default_currency": "MXN",
			}
		)
		stub.get_list = MagicMock(return_value=[{"total": 0}])

		with patch.object(cartera, "frappe", stub):
			with self.assertRaises(_StubValidationError):
				cartera.detalle_empresa_cartera("")
			detail = cartera.detalle_empresa_cartera("Empresa Uno")

		self.assertEqual(detail["company"], "Empresa Uno")
		self.assertEqual(detail["rfc"], "EUN200101AAA")
		self.assertEqual(detail["links"]["cierre"], "/bancos/cierre?empresa=Empresa+Uno")

	def test_detalle_empresa_cartera_blocks_unauthorized_company(self):
		stub = _make_stub_frappe(user="cp@despacho.mx", roles=("Contador",), perms={"Company": False})
		with patch.object(cartera, "frappe", stub):
			with self.assertRaises(_StubPermissionError):
				cartera.detalle_empresa_cartera("Privada SA")


@skipUnless(HAS_SITE, "needs a site")
class TestCarteraOnASite(IntegrationTestCase):
	"""The real tables: a field a stub accepts and the site does not have closes the whole page."""

	def setUp(self):
		frappe.set_user("Administrator")
		if not frappe.db.exists("DocType", "Accounts Settings"):
			self.skipTest("ERPNext is not installed")
		self.company = frappe.db.get_value("Company", {}, "name")
		if not self.company:
			self.skipTest("No company on this site")

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()

	def _row(self):
		return next(r for r in cartera.resumen_cartera()["empresas"] if r["company"] == self.company)

	def test_answers_with_the_companies_of_the_site(self):
		row = self._row()
		self.assertEqual(row["currency"], frappe.db.get_value("Company", self.company, "default_currency"))
		self.assertEqual(cartera.detalle_empresa_cartera(self.company)["company"], self.company)

	def test_reads_the_lock_where_the_close_writes_it(self):
		field = cartera._lock_field("Company")
		if field:
			frappe.db.set_value("Company", self.company, field, "2098-11-30", update_modified=False)
		else:
			frappe.db.set_single_value(
				"Accounts Settings", cartera._lock_field("Accounts Settings"), "2098-11-30"
			)
		self.assertEqual(self._row()["accounts_frozen_upto"], "2098-11-30")

	def test_refuses_whoever_the_owner_keeps_the_money_from(self):
		with patch.object(cartera.money, "hidden", return_value=True):
			with self.assertRaises(frappe.PermissionError):
				cartera.resumen_cartera()
			with self.assertRaises(frappe.PermissionError):
				cartera.detalle_empresa_cartera(self.company)
